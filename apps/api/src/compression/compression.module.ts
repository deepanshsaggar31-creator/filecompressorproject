import { Module } from '@nestjs/common';
import { JobsModule } from '../jobs/jobs.module';
import { CompressionController } from './compression.controller';
import { WorkerPoolService } from './worker-pool.service';

@Module({
  imports: [JobsModule],
  controllers: [CompressionController],
  providers: [WorkerPoolService],
  exports: [WorkerPoolService],
})
export class CompressionModule {}
