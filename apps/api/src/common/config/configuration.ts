export interface AppConfig {
  port: number;
  nodeEnv: string;
  frontendOrigin: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseJwksUrl: string;
  supabaseJwtSecret: string;
  maxUploadBytes: number;
  maxDecompressedBytes: number;
  workerPoolSize: number;
  maxQueueDepth: number;
  compressionTimeoutMs: number;
  rateLimitTtlMs: number;
  rateLimitMax: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`Invalid environment variable ${name}: expected positive integer, got "${raw}"`);
  }
  return value;
}

export function loadConfig(): AppConfig {
  const supabaseUrl = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
  const supabaseJwksUrl =
    process.env.SUPABASE_JWKS_URL?.trim() ||
    (supabaseUrl ? `${supabaseUrl}/auth/v1/.well-known/jwks.json` : '');

  return {
    port: parsePositiveInt(process.env.PORT, 3000, 'PORT'),
    nodeEnv: process.env.NODE_ENV ?? 'development',
    frontendOrigin: process.env.FRONTEND_ORIGIN ?? 'http://localhost:8080',
    supabaseUrl,
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY ?? '',
    supabaseJwksUrl,
    supabaseJwtSecret: process.env.SUPABASE_JWT_SECRET ?? '',
    maxUploadBytes: parsePositiveInt(process.env.MAX_UPLOAD_BYTES, 25 * 1024 * 1024, 'MAX_UPLOAD_BYTES'),
    maxDecompressedBytes: parsePositiveInt(
      process.env.MAX_DECOMPRESSED_BYTES,
      100 * 1024 * 1024,
      'MAX_DECOMPRESSED_BYTES',
    ),
    workerPoolSize: parsePositiveInt(process.env.WORKER_POOL_SIZE, 2, 'WORKER_POOL_SIZE'),
    maxQueueDepth: parsePositiveInt(process.env.MAX_QUEUE_DEPTH, 16, 'MAX_QUEUE_DEPTH'),
    compressionTimeoutMs: parsePositiveInt(
      process.env.COMPRESSION_TIMEOUT_MS,
      30_000,
      'COMPRESSION_TIMEOUT_MS',
    ),
    rateLimitTtlMs: parsePositiveInt(process.env.RATE_LIMIT_TTL_MS, 60_000, 'RATE_LIMIT_TTL_MS'),
    rateLimitMax: parsePositiveInt(process.env.RATE_LIMIT_MAX, 20, 'RATE_LIMIT_MAX'),
  };
}
