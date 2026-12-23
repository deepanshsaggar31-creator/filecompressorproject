import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { AuthenticatedUser } from '../auth/current-user.decorator';
import type { AlgorithmName } from '../compression';
import { sanitizeFilename } from '../compression/format/container';
import type { ListJobsQueryDto } from './dto/list-jobs-query.dto';

export const ARCHIVE_BUCKET = 'compressed-files';

export interface CompressionJobRecord {
  id: string;
  user_id: string;
  operation: 'compress' | 'decompress';
  algorithm: AlgorithmName;
  original_filename: string;
  original_size_bytes: number;
  output_size_bytes: number;
  ratio: number;
  duration_ms: number;
  checksum_crc32: string;
  options: Record<string, unknown>;
  status: 'completed' | 'failed';
  error_message: string | null;
  storage_path: string | null;
  created_at: string;
}

export interface CreateJobInput {
  id?: string;
  operation: 'compress' | 'decompress';
  algorithm: AlgorithmName;
  originalFilename: string;
  originalSizeBytes: number;
  outputSizeBytes: number;
  ratio: number;
  durationMs: number;
  checksumCrc32: string;
  options: Record<string, unknown>;
  status: 'completed' | 'failed';
  errorMessage?: string;
  storagePath?: string | null;
}

@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);

  constructor(private readonly config: ConfigService) {}

  private isDatabaseConfigured(): boolean {
    const url = this.config.get<string>('supabaseUrl') ?? '';
    const anonKey = this.config.get<string>('supabaseAnonKey') ?? '';
    return Boolean(url && anonKey);
  }

  /**
   * Build a request-scoped Supabase client carrying the caller's Bearer JWT so
   * Postgres Row Level Security (auth.uid() = user_id) is enforced at the DB layer.
   */
  private createUserClient(accessToken: string): SupabaseClient {
    const url = this.config.get<string>('supabaseUrl') ?? '';
    const anonKey = this.config.get<string>('supabaseAnonKey') ?? '';
    if (!url || !anonKey) {
      throw new ServiceUnavailableException(
        'Supabase Postgres is not configured (set SUPABASE_URL and SUPABASE_ANON_KEY)',
      );
    }

    return createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    });
  }

  /**
   * Best-effort upload of a compressed .cmpz archive to the private per-user
   * Supabase Storage bucket. Returns the storage path on success, or null.
   */
  async uploadArchiveSafe(
    user: AuthenticatedUser,
    storagePath: string,
    data: Uint8Array,
  ): Promise<string | null> {
    if (!this.isDatabaseConfigured()) {
      return null;
    }

    try {
      const client = this.createUserClient(user.accessToken);
      const { error } = await client.storage
        .from(ARCHIVE_BUCKET)
        .upload(storagePath, Buffer.from(data), {
          contentType: 'application/octet-stream',
          upsert: false,
        });

      if (error) {
        this.logger.warn(`Failed to upload archive "${storagePath}": ${error.message}`);
        return null;
      }
      return storagePath;
    } catch (err) {
      this.logger.warn(
        `Unexpected error uploading archive "${storagePath}": ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  /**
   * Best-effort job logging so a transient DB error never blocks returning
   * the user's compressed/decompressed file.
   */
  async recordJobSafe(user: AuthenticatedUser, input: CreateJobInput): Promise<string | null> {
    if (!this.isDatabaseConfigured()) {
      return null;
    }

    try {
      const client = this.createUserClient(user.accessToken);
      const { data, error } = await client
        .from('compression_jobs')
        .insert({
          ...(input.id ? { id: input.id } : {}),
          user_id: user.id,
          operation: input.operation,
          algorithm: input.algorithm,
          original_filename: input.originalFilename,
          original_size_bytes: input.originalSizeBytes,
          output_size_bytes: input.outputSizeBytes,
          ratio: input.ratio,
          duration_ms: input.durationMs,
          checksum_crc32: input.checksumCrc32,
          options: input.options,
          status: input.status,
          error_message: input.errorMessage ?? null,
          storage_path: input.storagePath ?? null,
        })
        .select('id')
        .single();

      if (error) {
        this.logger.warn(`Failed to record compression job: ${error.message}`);
        if (input.storagePath) {
          await client.storage.from(ARCHIVE_BUCKET).remove([input.storagePath]).catch(() => undefined);
        }
        return null;
      }
      return (data as { id: string } | null)?.id ?? null;
    } catch (err) {
      this.logger.warn(
        `Unexpected error recording compression job: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  async listJobs(
    user: AuthenticatedUser,
    query: ListJobsQueryDto,
  ): Promise<{ items: CompressionJobRecord[]; total: number; page: number; limit: number }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const from = (page - 1) * limit;
    const to = from + limit - 1;

    const client = this.createUserClient(user.accessToken);
    let builder = client
      .from('compression_jobs')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (query.algorithm) {
      builder = builder.eq('algorithm', query.algorithm);
    }
    if (query.operation) {
      builder = builder.eq('operation', query.operation);
    }

    const { data, error, count } = await builder;
    if (error) {
      this.logger.error(`Failed to list compression jobs: ${error.message}`);
      throw new ServiceUnavailableException('Unable to retrieve compression job history');
    }

    return {
      items: (data ?? []) as CompressionJobRecord[],
      total: count ?? 0,
      page,
      limit,
    };
  }

  async getJob(user: AuthenticatedUser, id: string): Promise<CompressionJobRecord> {
    const client = this.createUserClient(user.accessToken);
    const { data, error } = await client
      .from('compression_jobs')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      this.logger.error(`Failed to get compression job ${id}: ${error.message}`);
      throw new ServiceUnavailableException('Unable to retrieve compression job');
    }
    if (!data) {
      throw new NotFoundException(`Compression job "${id}" not found`);
    }
    return data as CompressionJobRecord;
  }

  async downloadJobArchive(
    user: AuthenticatedUser,
    id: string,
  ): Promise<{ data: Buffer; filename: string }> {
    const job = await this.getJob(user, id);
    if (!job.storage_path) {
      throw new NotFoundException(
        `Compressed archive for job "${id}" is not stored (only newly compressed jobs are saved for download)`,
      );
    }

    const client = this.createUserClient(user.accessToken);
    const { data, error } = await client.storage
      .from(ARCHIVE_BUCKET)
      .download(job.storage_path);

    if (error || !data) {
      this.logger.error(
        `Failed to download archive "${job.storage_path}" for job ${id}: ${error?.message ?? 'empty body'}`,
      );
      throw new NotFoundException(`Stored archive for job "${id}" could not be found`);
    }

    const safeName = sanitizeFilename(job.original_filename);
    const filename =
      job.operation === 'compress' && !safeName.toLowerCase().endsWith('.cmpz')
        ? `${safeName}.cmpz`
        : safeName;

    return {
      data: Buffer.from(await data.arrayBuffer()),
      filename,
    };
  }

  async deleteJob(user: AuthenticatedUser, id: string): Promise<void> {
    const client = this.createUserClient(user.accessToken);
    const { data, error } = await client
      .from('compression_jobs')
      .delete()
      .eq('id', id)
      .select('id, storage_path')
      .maybeSingle();

    if (error) {
      this.logger.error(`Failed to delete compression job ${id}: ${error.message}`);
      throw new ServiceUnavailableException('Unable to delete compression job');
    }
    if (!data) {
      throw new NotFoundException(`Compression job "${id}" not found`);
    }

    const storagePath = (data as { storage_path?: string | null }).storage_path;
    if (storagePath) {
      const { error: removeError } = await client.storage
        .from(ARCHIVE_BUCKET)
        .remove([storagePath]);
      if (removeError) {
        this.logger.warn(
          `Deleted job ${id} but failed to remove storage object "${storagePath}": ${removeError.message}`,
        );
      }
    }
  }
}
