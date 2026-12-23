import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { CompressionError, CompressionErrorCode } from '../../compression/format/errors';
import type { RequestWithId } from '../middleware/request-id.middleware';

function mapCompressionErrorStatus(code: CompressionErrorCode): number {
  switch (code) {
    case 'INVALID_MAGIC':
    case 'UNSUPPORTED_VERSION':
    case 'UNSUPPORTED_ALGORITHM':
    case 'INVALID_OPTIONS':
      return HttpStatus.BAD_REQUEST;
    case 'DECOMPRESSION_LIMIT_EXCEEDED':
      return HttpStatus.PAYLOAD_TOO_LARGE;
    case 'TRUNCATED_INPUT':
    case 'CORRUPT_DATA':
    case 'CRC_MISMATCH':
      return HttpStatus.UNPROCESSABLE_ENTITY;
    default:
      return HttpStatus.INTERNAL_SERVER_ERROR;
  }
}

function statusLabel(status: number): string {
  switch (status) {
    case 400:
      return 'Bad Request';
    case 401:
      return 'Unauthorized';
    case 403:
      return 'Forbidden';
    case 404:
      return 'Not Found';
    case 413:
      return 'Payload Too Large';
    case 422:
      return 'Unprocessable Entity';
    case 429:
      return 'Too Many Requests';
    case 503:
      return 'Service Unavailable';
    case 504:
      return 'Gateway Timeout';
    default:
      return 'Internal Server Error';
  }
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<RequestWithId>();
    const requestId = req.requestId ?? 'unknown';

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'An unexpected internal error occurred';
    let code: string | undefined;

    if (exception instanceof CompressionError) {
      status = mapCompressionErrorStatus(exception.code);
      message = exception.message;
      code = exception.code;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (body && typeof body === 'object' && 'message' in body) {
        message = (body as { message: string | string[] }).message;
      } else {
        message = exception.message;
      }
    } else if (
      exception &&
      typeof exception === 'object' &&
      'code' in exception &&
      (exception as { code: unknown }).code === 'LIMIT_FILE_SIZE'
    ) {
      status = HttpStatus.PAYLOAD_TOO_LARGE;
      message = 'Uploaded file exceeds the configured MAX_UPLOAD_BYTES limit';
      code = 'UPLOAD_LIMIT_EXCEEDED';
    } else {
      this.logger.error(
        `Unhandled exception [requestId=${requestId}]`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    res.status(status).json({
      statusCode: status,
      error: statusLabel(status),
      ...(code ? { code } : {}),
      message,
      requestId,
      timestamp: new Date().toISOString(),
    });
  }
}
