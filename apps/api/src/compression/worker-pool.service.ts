import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import {
  GatewayTimeoutException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { WorkerResponse, WorkerTask } from './codec.worker';
import {
  AlgorithmName,
  BenchmarkEntry,
  CompressionError,
  CompressOptions,
  CompressResult,
  DecompressOptions,
  DecompressResult,
} from './index';

interface WorkerSlot {
  worker: Worker;
  busy: boolean;
  currentTaskId: number | null;
}

interface PendingTask {
  task: WorkerTask;
  resolve: (value: WorkerResponse) => void;
  reject: (reason: unknown) => void;
  timer: NodeJS.Timeout | null;
  slot: WorkerSlot | null;
}

function toOwnedArrayBuffer(input: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  return copy.buffer;
}

@Injectable()
export class WorkerPoolService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkerPoolService.name);
  private readonly slots: WorkerSlot[] = [];
  private readonly queue: PendingTask[] = [];
  private readonly inFlight = new Map<number, PendingTask>();
  private nextTaskId = 1;
  private shuttingDown = false;
  private workerPath = '';

  private poolSize = 2;
  private maxQueueDepth = 16;
  private timeoutMs = 30_000;

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    this.poolSize = this.config.get<number>('workerPoolSize') ?? 2;
    this.maxQueueDepth = this.config.get<number>('maxQueueDepth') ?? 16;
    this.timeoutMs = this.config.get<number>('compressionTimeoutMs') ?? 30_000;

    const adjacentJs = join(__dirname, 'codec.worker.js');
    const distJs = resolve(process.cwd(), 'dist/src/compression/codec.worker.js');
    this.workerPath = existsSync(adjacentJs) ? adjacentJs : distJs;

    if (!existsSync(this.workerPath)) {
      throw new Error(
        `Compiled codec worker not found at ${this.workerPath}. Run "npm run build" before starting the API or E2E tests.`,
      );
    }

    for (let i = 0; i < this.poolSize; i++) {
      this.slots.push(this.createSlot());
    }
    this.logger.log(`Codec worker pool initialized (size=${this.poolSize}, worker=${this.workerPath})`);
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;

    while (this.queue.length > 0) {
      const pending = this.queue.shift()!;
      pending.reject(new ServiceUnavailableException('Server is shutting down'));
    }

    for (const pending of this.inFlight.values()) {
      if (pending.timer) clearTimeout(pending.timer);
      pending.reject(new ServiceUnavailableException('Server is shutting down'));
    }
    this.inFlight.clear();

    await Promise.all(this.slots.map((slot) => slot.worker.terminate()));
    this.slots.length = 0;
  }

  getStats(): { size: number; active: number; queued: number } {
    let active = 0;
    for (const slot of this.slots) {
      if (slot.busy) active++;
    }
    return {
      size: this.slots.length,
      active,
      queued: this.queue.length,
    };
  }

  async compress(input: Uint8Array, options: CompressOptions): Promise<CompressResult> {
    const res = await this.enqueue({
      id: this.nextTaskId++,
      type: 'compress',
      data: toOwnedArrayBuffer(input),
      options,
    });
    if (!res.ok || res.type !== 'compress') {
      throw new Error('Unexpected worker response type for compress');
    }
    return {
      data: new Uint8Array(res.data),
      metrics: res.metrics,
    };
  }

  async decompress(input: Uint8Array, options: DecompressOptions = {}): Promise<DecompressResult> {
    const res = await this.enqueue({
      id: this.nextTaskId++,
      type: 'decompress',
      data: toOwnedArrayBuffer(input),
      options,
    });
    if (!res.ok || res.type !== 'decompress') {
      throw new Error('Unexpected worker response type for decompress');
    }
    return {
      data: new Uint8Array(res.data),
      metrics: res.metrics,
    };
  }

  async benchmark(input: Uint8Array, filename: string): Promise<BenchmarkEntry[]> {
    const algorithms: AlgorithmName[] = ['huffman', 'lzw', 'bwt'];
    const entries = await Promise.all(
      algorithms.map(async (algorithm) => {
        const startedAt = performance.now();
        const { metrics } = await this.compress(input, { algorithm, filename });
        const elapsedSec = Math.max((performance.now() - startedAt) / 1000, 0.0001);
        const throughputMBps = Number(((input.length / (1024 * 1024)) / elapsedSec).toFixed(2));
        return {
          ...metrics,
          throughputMBps,
        };
      }),
    );
    return entries;
  }

  private createSlot(): WorkerSlot {
    const worker = new Worker(this.workerPath);
    const slot: WorkerSlot = {
      worker,
      busy: false,
      currentTaskId: null,
    };

    worker.on('message', (response: WorkerResponse) => {
      const pending = this.inFlight.get(response.id);
      if (!pending) {
        return;
      }
      this.inFlight.delete(response.id);
      if (pending.timer) {
        clearTimeout(pending.timer);
      }
      slot.busy = false;
      slot.currentTaskId = null;

      if (response.ok) {
        pending.resolve(response);
      } else if (response.errorCode) {
        pending.reject(new CompressionError(response.errorCode, response.message));
      } else {
        pending.reject(new Error(response.message));
      }

      this.drainQueue();
    });

    worker.on('error', (err) => {
      this.logger.error(`Codec worker crashed: ${err.message}`);
      this.handleWorkerFailure(slot, err);
    });

    worker.on('exit', (code) => {
      if (this.shuttingDown) {
        return;
      }
      if (code !== 0) {
        this.logger.warn(`Codec worker exited unexpectedly with code ${code}; respawning`);
        this.handleWorkerFailure(slot, new Error(`Codec worker exited with code ${code}`));
      }
    });

    return slot;
  }

  private handleWorkerFailure(slot: WorkerSlot, err: Error): void {
    if (slot.currentTaskId !== null) {
      const pending = this.inFlight.get(slot.currentTaskId);
      if (pending) {
        this.inFlight.delete(slot.currentTaskId);
        if (pending.timer) clearTimeout(pending.timer);
        pending.reject(err);
      }
    }

    const idx = this.slots.indexOf(slot);
    if (idx !== -1 && !this.shuttingDown) {
      this.slots[idx] = this.createSlot();
    }
    this.drainQueue();
  }

  private enqueue(task: WorkerTask): Promise<WorkerResponse> {
    if (this.shuttingDown) {
      return Promise.reject(new ServiceUnavailableException('Server is shutting down'));
    }

    const hasFreeSlot = this.slots.some((slot) => !slot.busy);
    if (!hasFreeSlot && this.queue.length >= this.maxQueueDepth) {
      return Promise.reject(
        new ServiceUnavailableException('Compression worker queue is full; please retry shortly'),
      );
    }

    return new Promise<WorkerResponse>((resolve, reject) => {
      this.queue.push({ task, resolve, reject, timer: null, slot: null });
      this.drainQueue();
    });
  }

  private drainQueue(): void {
    if (this.shuttingDown) {
      return;
    }

    while (this.queue.length > 0) {
      const freeSlot = this.slots.find((slot) => !slot.busy);
      if (!freeSlot) {
        return;
      }

      const pending = this.queue.shift()!;
      freeSlot.busy = true;
      freeSlot.currentTaskId = pending.task.id;
      pending.slot = freeSlot;

      this.inFlight.set(pending.task.id, pending);
      pending.timer = setTimeout(() => {
        if (!this.inFlight.has(pending.task.id)) {
          return;
        }
        this.inFlight.delete(pending.task.id);
        pending.reject(
          new GatewayTimeoutException(
            `Compression task exceeded timeout of ${this.timeoutMs} ms`,
          ),
        );
        const idx = this.slots.indexOf(freeSlot);
        void freeSlot.worker.terminate();
        if (idx !== -1 && !this.shuttingDown) {
          this.slots[idx] = this.createSlot();
        }
        this.drainQueue();
      }, this.timeoutMs);

      freeSlot.worker.postMessage(pending.task, [pending.task.data]);
    }
  }
}
