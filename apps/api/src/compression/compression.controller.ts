import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { AuthenticatedUser, CurrentUser } from '../auth/current-user.decorator';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard';
import { JobsService } from '../jobs/jobs.service';
import { CodecOptionsDto, CompressRequestDto } from './dto/compress.dto';
import { sanitizeFilename } from './format/container';
import { WorkerPoolService } from './worker-pool.service';

function buildContentDisposition(filename: string): string {
  const safe = sanitizeFilename(filename);
  const asciiFallback = safe.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const utf8Encoded = encodeURIComponent(safe);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${utf8Encoded}`;
}

@Controller()
@UseGuards(SupabaseAuthGuard)
export class CompressionController {
  constructor(
    private readonly workerPool: WorkerPoolService,
    private readonly jobsService: JobsService,
    private readonly config: ConfigService,
  ) {}

  private assertFileSize(file?: Express.Multer.File): asserts file is Express.Multer.File {
    if (!file) {
      throw new BadRequestException('Missing multipart file field "file"');
    }
    const maxUploadBytes = this.config.get<number>('maxUploadBytes') ?? 25 * 1024 * 1024;
    if (file.size > maxUploadBytes) {
      throw new BadRequestException(
        `Uploaded file (${file.size} bytes) exceeds MAX_UPLOAD_BYTES (${maxUploadBytes} bytes)`,
      );
    }
  }

  private parseCodecOptions(raw?: string): CodecOptionsDto {
    if (!raw || raw.trim() === '') {
      return {};
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new BadRequestException('Field "options" must be valid JSON');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new BadRequestException('Field "options" must be a JSON object');
    }
    const dto = plainToInstance(CodecOptionsDto, parsed);
    const errors = validateSync(dto, { whitelist: true, forbidNonWhitelisted: true });
    if (errors.length > 0) {
      throw new BadRequestException(
        errors.map((e) => Object.values(e.constraints ?? {}).join(', ')).join('; '),
      );
    }
    return dto;
  }

  @Post('compress')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: {
        fileSize: Number(process.env.MAX_UPLOAD_BYTES) || 25 * 1024 * 1024,
        files: 1,
      },
    }),
  )
  async compressFile(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: CompressRequestDto,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ): Promise<void> {
    this.assertFileSize(file);
    const options = this.parseCodecOptions(body.options);
    const safeInputName = sanitizeFilename(file.originalname);

    const result = await this.workerPool.compress(file.buffer, {
      algorithm: body.algorithm,
      filename: safeInputName,
      lzwMaxBits: options.lzwMaxBits,
      bwtBlockSize: options.bwtBlockSize,
      bwtOnly: options.bwtOnly,
    });

    const candidateJobId = randomUUID();
    const storagePath = await this.jobsService.uploadArchiveSafe(
      user,
      `${user.id}/${candidateJobId}.cmpz`,
      result.data,
    );

    const jobId = await this.jobsService.recordJobSafe(user, {
      id: candidateJobId,
      operation: 'compress',
      algorithm: result.metrics.algorithm,
      originalFilename: safeInputName,
      originalSizeBytes: result.metrics.originalSize,
      outputSizeBytes: result.metrics.outputSize,
      ratio: result.metrics.ratio,
      durationMs: result.metrics.durationMs,
      checksumCrc32: result.metrics.crc32,
      options: options as Record<string, unknown>,
      status: 'completed',
      storagePath,
    });

    const downloadName = `${safeInputName}.cmpz`;
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', String(result.data.byteLength));
    res.setHeader('Content-Disposition', buildContentDisposition(downloadName));
    res.setHeader('X-Algorithm', result.metrics.algorithm);
    res.setHeader('X-Original-Size', String(result.metrics.originalSize));
    res.setHeader('X-Output-Size', String(result.metrics.outputSize));
    res.setHeader('X-Compression-Ratio', String(result.metrics.ratio));
    res.setHeader('X-Space-Saved-Pct', String(result.metrics.spaceSavedPct));
    res.setHeader('X-Duration-Ms', String(result.metrics.durationMs));
    res.setHeader('X-CRC32', result.metrics.crc32);
    res.setHeader('X-Expanded', String(result.metrics.expanded));
    res.setHeader('X-Stored', String(Boolean(result.metrics.stored)));
    if (jobId) {
      res.setHeader('X-Job-Id', jobId);
    }
    res.status(200).send(Buffer.from(result.data));
  }

  @Post('decompress')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: {
        fileSize: Number(process.env.MAX_UPLOAD_BYTES) || 25 * 1024 * 1024,
        files: 1,
      },
    }),
  )
  async decompressFile(
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ): Promise<void> {
    this.assertFileSize(file);
    const maxDecompressedBytes =
      this.config.get<number>('maxDecompressedBytes') ?? 100 * 1024 * 1024;

    const result = await this.workerPool.decompress(file.buffer, {
      maxDecompressedBytes,
    });

    const restoredName = sanitizeFilename(result.metrics.filename);
    const jobId = await this.jobsService.recordJobSafe(user, {
      operation: 'decompress',
      algorithm: result.metrics.algorithm,
      originalFilename: restoredName,
      originalSizeBytes: result.metrics.originalSize,
      outputSizeBytes: result.metrics.outputSize,
      ratio: result.metrics.ratio,
      durationMs: result.metrics.durationMs,
      checksumCrc32: result.metrics.crc32,
      options: result.metrics.bwtOnly !== undefined ? { bwtOnly: result.metrics.bwtOnly } : {},
      status: 'completed',
    });

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', String(result.data.byteLength));
    res.setHeader('Content-Disposition', buildContentDisposition(restoredName));
    res.setHeader('X-Algorithm', result.metrics.algorithm);
    res.setHeader('X-Original-Size', String(result.metrics.originalSize));
    res.setHeader('X-Output-Size', String(result.metrics.outputSize));
    res.setHeader('X-Compression-Ratio', String(result.metrics.ratio));
    res.setHeader('X-Space-Saved-Pct', String(result.metrics.spaceSavedPct));
    res.setHeader('X-Duration-Ms', String(result.metrics.durationMs));
    res.setHeader('X-CRC32', result.metrics.crc32);
    res.setHeader('X-Expanded', 'false');
    if (jobId) {
      res.setHeader('X-Job-Id', jobId);
    }
    res.status(200).send(Buffer.from(result.data));
  }

  @Post('benchmark')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: {
        fileSize: Number(process.env.MAX_UPLOAD_BYTES) || 25 * 1024 * 1024,
        files: 1,
      },
    }),
  )
  async benchmarkFile(@UploadedFile() file: Express.Multer.File | undefined) {
    this.assertFileSize(file);
    const safeName = sanitizeFilename(file.originalname);
    const results = await this.workerPool.benchmark(file.buffer, safeName);
    return {
      filename: safeName,
      originalSize: file.size,
      results,
    };
  }
}
