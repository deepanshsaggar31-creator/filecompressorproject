import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { exportJWK, generateKeyPair, KeyLike, SignJWT } from 'jose';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { compress } from '../src/compression';
import { EXPOSED_HEADERS } from '../src/common/config/http.constants';

const ISSUER_BASE = 'https://mock-project.supabase.co';
const EXPECTED_ISSUER = `${ISSUER_BASE}/auth/v1`;

describe('Phase 2 — NestJS API & Auth E2E', () => {
  let app: INestApplication;
  let jwksServer: Server;
  let privateKey: KeyLike;
  let validToken: string;

  async function signTestJwt(overrides: {
    sub?: string;
    email?: string;
    aud?: string;
    iss?: string;
    exp?: string;
  } = {}): Promise<string> {
    return new SignJWT({
      email: overrides.email ?? 'dev@example.com',
      role: 'authenticated',
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
      .setSubject(overrides.sub ?? '11111111-1111-4111-8111-111111111111')
      .setAudience(overrides.aud ?? 'authenticated')
      .setIssuer(overrides.iss ?? EXPECTED_ISSUER)
      .setIssuedAt()
      .setExpirationTime(overrides.exp ?? '1h')
      .sign(privateKey);
  }

  beforeAll(async () => {
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    const publicJwk = await exportJWK(pair.publicKey);
    publicJwk.kid = 'test-key-1';
    publicJwk.use = 'sig';
    publicJwk.alg = 'RS256';

    jwksServer = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ keys: [publicJwk] }));
    });
    await new Promise<void>((resolve) => jwksServer.listen(0, '127.0.0.1', () => resolve()));
    const { port } = jwksServer.address() as AddressInfo;

    process.env.SUPABASE_URL = ISSUER_BASE;
    process.env.SUPABASE_JWKS_URL = `http://127.0.0.1:${port}/jwks.json`;
    process.env.SUPABASE_ANON_KEY = ''; // Disable real Postgres writes in E2E
    process.env.SUPABASE_JWT_SECRET = '';
    process.env.WORKER_POOL_SIZE = '2';
    process.env.MAX_DECOMPRESSED_BYTES = '2048';
    process.env.RATE_LIMIT_MAX = '100';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableCors({ origin: true, exposedHeaders: EXPOSED_HEADERS });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    validToken = await signTestJwt();
  });

  afterAll(async () => {
    await app?.close();
    await new Promise<void>((resolve) => jwksServer?.close(() => resolve()));
  });

  it('GET /api/health is public and reports worker pool status', async () => {
    const res = await request(app.getHttpServer()).get('/api/health').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.workers.size).toBe(2);
    expect(res.body.workers.active).toBe(0);
    expect(res.headers['x-request-id']).toBeDefined();
  });

  describe('SupabaseAuthGuard (JWKS RS256)', () => {
    it('rejects missing, malformed, expired, wrong-audience, and wrong-issuer tokens', async () => {
      await request(app.getHttpServer()).get('/api/auth/me').expect(401);
      await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', 'Basic abc')
        .expect(401);

      const expired = await signTestJwt({ exp: '0s' });
      await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${expired}`)
        .expect(401);

      const wrongAud = await signTestJwt({ aud: 'anon' });
      await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${wrongAud}`)
        .expect(401);

      const wrongIss = await signTestJwt({ iss: 'https://evil.example.com/auth/v1' });
      await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${wrongIss}`)
        .expect(401);
    });

    it('accepts a valid JWKS-signed token and returns user claims', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${validToken}`)
        .expect(200);

      expect(res.body).toEqual({
        id: '11111111-1111-4111-8111-111111111111',
        email: 'dev@example.com',
        role: 'authenticated',
      });
    });
  });

  describe('Compression & Decompression Endpoints', () => {
    const sample = Buffer.from(
      'Burrows-Wheeler Transform + Move-To-Front + RLE0 + Canonical Huffman compression test!\n'.repeat(
        18,
      ),
    );

    const parseBinary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    };

    it.each(['huffman', 'lzw', 'bwt'] as const)(
      'round-trips %s via POST /api/compress and POST /api/decompress',
      async (algorithm) => {
        const compRes = await request(app.getHttpServer())
          .post('/api/compress')
          .set('Authorization', `Bearer ${validToken}`)
          .field('algorithm', algorithm)
          .attach('file', sample, '../../etc/passwd')
          .buffer(true)
          .parse(parseBinary)
          .expect(200);

        expect(compRes.headers['x-algorithm']).toBe(algorithm);
        expect(Number(compRes.headers['x-original-size'])).toBe(sample.length);
        expect(Number(compRes.headers['x-output-size'])).toBe((compRes.body as Buffer).length);
        expect(compRes.headers['x-crc32']).toMatch(/^[0-9A-F]{8}$/);
        expect(compRes.headers['content-disposition']).toContain('passwd.cmpz');
        expect(compRes.headers['content-disposition']).not.toContain('..');

        const decompRes = await request(app.getHttpServer())
          .post('/api/decompress')
          .set('Authorization', `Bearer ${validToken}`)
          .attach('file', compRes.body as Buffer, 'passwd.cmpz')
          .buffer(true)
          .parse(parseBinary)
          .expect(200);

        expect(decompRes.headers['x-algorithm']).toBe(algorithm);
        expect(decompRes.headers['x-crc32']).toBe(compRes.headers['x-crc32']);
        expect(Buffer.compare(decompRes.body as Buffer, sample)).toBe(0);
      },
    );

    it('runs POST /api/benchmark across all three algorithms', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/benchmark')
        .set('Authorization', `Bearer ${validToken}`)
        .attach('file', sample, 'notes.txt')
        .expect(201);

      expect(res.body.filename).toBe('notes.txt');
      expect(res.body.originalSize).toBe(sample.length);
      expect(res.body.results).toHaveLength(3);
      expect(res.body.results.map((r: { algorithm: string }) => r.algorithm).sort()).toEqual([
        'bwt',
        'huffman',
        'lzw',
      ]);
    });

    it('maps invalid magic, corrupt data, CRC mismatch, bomb guard, and invalid options', async () => {
      // Bad magic -> 400
      await request(app.getHttpServer())
        .post('/api/decompress')
        .set('Authorization', `Bearer ${validToken}`)
        .attach('file', Buffer.alloc(40, 0x42), 'fake.cmpz')
        .expect(400);

      // Invalid algorithm -> 400
      await request(app.getHttpServer())
        .post('/api/compress')
        .set('Authorization', `Bearer ${validToken}`)
        .field('algorithm', 'gzip')
        .attach('file', sample, 'notes.txt')
        .expect(400);

      // Invalid options JSON -> 400
      await request(app.getHttpServer())
        .post('/api/compress')
        .set('Authorization', `Bearer ${validToken}`)
        .field('algorithm', 'lzw')
        .field('options', '{not-json')
        .attach('file', sample, 'notes.txt')
        .expect(400);

      // CRC mismatch -> 422
      const validCmpz = Buffer.from(compress(sample, { algorithm: 'lzw' }).data);
      validCmpz[18] ^= 0xff;
      const crcRes = await request(app.getHttpServer())
        .post('/api/decompress')
        .set('Authorization', `Bearer ${validToken}`)
        .attach('file', validCmpz, 'corrupt.cmpz')
        .expect(422);
      expect(crcRes.body.code).toBe('CRC_MISMATCH');

      // Decompression bomb guard -> 413 (MAX_DECOMPRESSED_BYTES=2048 in test)
      const huge = Buffer.alloc(4096, 0x61);
      const hugeCmpz = Buffer.from(compress(huge, { algorithm: 'bwt' }).data);
      const bombRes = await request(app.getHttpServer())
        .post('/api/decompress')
        .set('Authorization', `Bearer ${validToken}`)
        .attach('file', hugeCmpz, 'bomb.cmpz')
        .expect(413);
      expect(bombRes.body.code).toBe('DECOMPRESSION_LIMIT_EXCEEDED');
    });
  });

  describe('Jobs Endpoints Validation', () => {
    it('protects /api/jobs and validates UUID params', async () => {
      await request(app.getHttpServer()).get('/api/jobs').expect(401);
      await request(app.getHttpServer()).get('/api/jobs/00000000-0000-4000-8000-000000000000/download').expect(401);
      await request(app.getHttpServer())
        .get('/api/jobs/not-a-uuid')
        .set('Authorization', `Bearer ${validToken}`)
        .expect(400);
      await request(app.getHttpServer())
        .get('/api/jobs/not-a-uuid/download')
        .set('Authorization', `Bearer ${validToken}`)
        .expect(400);
      await request(app.getHttpServer())
        .get('/api/jobs')
        .set('Authorization', `Bearer ${validToken}`)
        .expect(503); // Supabase DB intentionally unconfigured in isolated E2E test
      await request(app.getHttpServer())
        .get('/api/jobs/00000000-0000-4000-8000-000000000000/download')
        .set('Authorization', `Bearer ${validToken}`)
        .expect(503);
    });
  });
});
