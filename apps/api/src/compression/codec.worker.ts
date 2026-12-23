import { parentPort } from 'node:worker_threads';
import {
  benchmark,
  BenchmarkEntry,
  compress,
  CompressionError,
  CompressionErrorCode,
  CompressionMetrics,
  CompressOptions,
  decompress,
  DecompressOptions,
} from './index';

export type WorkerTask =
  | {
      id: number;
      type: 'compress';
      data: ArrayBuffer;
      options: CompressOptions;
    }
  | {
      id: number;
      type: 'decompress';
      data: ArrayBuffer;
      options: DecompressOptions;
    }
  | {
      id: number;
      type: 'benchmark';
      data: ArrayBuffer;
      filename: string;
    };

export type WorkerResponse =
  | {
      id: number;
      ok: true;
      type: 'compress' | 'decompress';
      data: ArrayBuffer;
      metrics: CompressionMetrics;
    }
  | {
      id: number;
      ok: true;
      type: 'benchmark';
      results: BenchmarkEntry[];
    }
  | {
      id: number;
      ok: false;
      errorName: string;
      errorCode?: CompressionErrorCode;
      message: string;
    };

if (!parentPort) {
  throw new Error('codec.worker must be run inside a Node worker_threads Worker');
}

const port = parentPort;

function toOwnedArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
    return bytes.buffer as ArrayBuffer;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

port.on('message', (task: WorkerTask) => {
  try {
    const input = new Uint8Array(task.data);

    if (task.type === 'compress') {
      const result = compress(input, task.options);
      const buffer = toOwnedArrayBuffer(result.data);
      const response: WorkerResponse = {
        id: task.id,
        ok: true,
        type: 'compress',
        data: buffer,
        metrics: result.metrics,
      };
      port.postMessage(response, [buffer]);
      return;
    }

    if (task.type === 'decompress') {
      const result = decompress(input, task.options);
      const buffer = toOwnedArrayBuffer(result.data);
      const response: WorkerResponse = {
        id: task.id,
        ok: true,
        type: 'decompress',
        data: buffer,
        metrics: result.metrics,
      };
      port.postMessage(response, [buffer]);
      return;
    }

    if (task.type === 'benchmark') {
      const results = benchmark(input, task.filename);
      const response: WorkerResponse = {
        id: task.id,
        ok: true,
        type: 'benchmark',
        results,
      };
      port.postMessage(response);
      return;
    }

    throw new Error(`Unknown worker task type`);
  } catch (err) {
    const response: WorkerResponse =
      err instanceof CompressionError
        ? {
            id: task.id,
            ok: false,
            errorName: err.name,
            errorCode: err.code,
            message: err.message,
          }
        : {
            id: task.id,
            ok: false,
            errorName: err instanceof Error ? err.name : 'Error',
            message: err instanceof Error ? err.message : String(err),
          };
    port.postMessage(response);
  }
});
