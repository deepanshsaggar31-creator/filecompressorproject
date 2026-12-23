import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { WorkerPoolService } from '../compression/worker-pool.service';

@Controller('health')
export class HealthController {
  constructor(private readonly workerPool: WorkerPoolService) {}

  @Get()
  @SkipThrottle()
  check() {
    return {
      status: 'ok',
      uptimeSec: Math.floor(process.uptime()),
      workers: this.workerPool.getStats(),
    };
  }
}
