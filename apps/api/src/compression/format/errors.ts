export type CompressionErrorCode =
  | 'INVALID_MAGIC'
  | 'UNSUPPORTED_VERSION'
  | 'UNSUPPORTED_ALGORITHM'
  | 'TRUNCATED_INPUT'
  | 'CORRUPT_DATA'
  | 'CRC_MISMATCH'
  | 'DECOMPRESSION_LIMIT_EXCEEDED'
  | 'INVALID_OPTIONS';

export class CompressionError extends Error {
  readonly code: CompressionErrorCode;

  constructor(code: CompressionErrorCode, message: string) {
    super(message);
    this.name = 'CompressionError';
    this.code = code;
  }
}
