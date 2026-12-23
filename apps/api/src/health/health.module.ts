import { Module } from '@nestjs/common';
import { CompressionModule } from '../compression/compression.module';
import { HealthController } from './health.controller';

@Module({
  imports: [CompressionModule],
  controllers: [HealthController],
})
export class HealthModule {}
