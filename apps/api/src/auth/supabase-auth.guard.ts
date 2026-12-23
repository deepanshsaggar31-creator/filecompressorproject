import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createRemoteJWKSet, JWTPayload, jwtVerify } from 'jose';
import type { Request } from 'express';
import type { AuthenticatedUser } from './current-user.decorator';

interface RequestWithUser extends Request {
  user?: AuthenticatedUser;
}

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  private readonly logger = new Logger(SupabaseAuthGuard.name);
  private jwksUrl = '';
  private jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

  constructor(private readonly config: ConfigService) {}

  private getJwks(url: string): ReturnType<typeof createRemoteJWKSet> {
    if (!this.jwks || this.jwksUrl !== url) {
      this.jwksUrl = url;
      this.jwks = createRemoteJWKSet(new URL(url));
    }
    return this.jwks;
  }

  private extractBearerToken(req: Request): string {
    const header = req.header('authorization');
    if (!header) {
      throw new UnauthorizedException('Missing Authorization header');
    }
    const parts = header.split(' ');
    if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1].trim()) {
      throw new UnauthorizedException('Invalid Authorization header format (expected Bearer token)');
    }
    return parts[1].trim();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestWithUser>();
    const token = this.extractBearerToken(req);

    const supabaseUrl = (this.config.get<string>('supabaseUrl') ?? '').replace(/\/+$/, '');
    const jwksUrl = this.config.get<string>('supabaseJwksUrl') ?? '';
    const jwtSecret = this.config.get<string>('supabaseJwtSecret') ?? '';

    if (!jwksUrl && !jwtSecret) {
      this.logger.error('Neither SUPABASE_JWKS_URL/SUPABASE_URL nor SUPABASE_JWT_SECRET is configured');
      throw new ServiceUnavailableException('Authentication verifier is not configured');
    }

    const expectedIssuer = supabaseUrl ? `${supabaseUrl}/auth/v1` : undefined;
    let payload: JWTPayload | null = null;

    // Primary: asymmetric JWT verification via Supabase JWKS (ES256 / RS256)
    if (jwksUrl) {
      try {
        const result = await jwtVerify(token, this.getJwks(jwksUrl), {
          audience: 'authenticated',
          ...(expectedIssuer ? { issuer: expectedIssuer } : {}),
        });
        payload = result.payload;
      } catch (err) {
        // Only fall back to legacy HS256 secret if explicitly configured.
        if (!jwtSecret) {
          throw new UnauthorizedException('Invalid or expired access token');
        }
        this.logger.debug(
          `JWKS verification failed, trying configured HS256 fallback: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    // Compatibility fallback: legacy/self-hosted Supabase HS256 secret
    if (!payload && jwtSecret) {
      try {
        const secretBytes = new TextEncoder().encode(jwtSecret);
        const result = await jwtVerify(token, secretBytes, {
          algorithms: ['HS256'],
          audience: 'authenticated',
          ...(expectedIssuer ? { issuer: expectedIssuer } : {}),
        });
        payload = result.payload;
      } catch {
        throw new UnauthorizedException('Invalid or expired access token');
      }
    }

    if (!payload || typeof payload.sub !== 'string' || !payload.sub) {
      throw new UnauthorizedException('Access token missing valid subject claim');
    }

    // Security note: never rely on user_metadata for authorization decisions.
    req.user = {
      id: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : null,
      role: typeof payload.role === 'string' ? payload.role : 'authenticated',
      accessToken: token,
    };

    return true;
  }
}
