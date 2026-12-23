import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { EXPOSED_HEADERS } from './common/config/http.constants';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(ConfigService);
  const logger = new Logger('Bootstrap');

  // Trust first reverse-proxy hop (Nginx / cloud load balancer) so ThrottlerGuard
  // rate-limits per real client IP rather than collapsing all users onto one IP.
  app.set('trust proxy', 1);

  app.setGlobalPrefix('api');
  app.use(helmet());

  const frontendOrigin = config.get<string>('frontendOrigin') ?? 'http://localhost:8080';
  app.enableCors({
    origin: frontendOrigin.split(',').map((o) => o.trim()).filter(Boolean),
    credentials: true,
    exposedHeaders: EXPOSED_HEADERS,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.enableShutdownHooks();

  const port = config.get<number>('port') ?? 3000;
  await app.listen(port, '0.0.0.0');
  logger.log(`Compression API listening on http://0.0.0.0:${port}/api`);
}

void bootstrap();
