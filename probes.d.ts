import type { ReplayChunk } from './index.js';

export type ProbeResult =
  | { ok: true; cuts: number; failed: 0 }
  | {
      ok: false;
      cuts: number;
      failed: number;
      first: 'whole' | `split:${number}`;
      reason: 'reader-threw' | 'text-mismatch';
    };

/** Compare the final text from a whole response and every single byte cut. */
export function probe(
  readText: (response: Response) => string | PromiseLike<string>
): Promise<ProbeResult>;

export interface DeliveryInput {
  stream: ReadableStream<ReplayChunk>;
  onChunk: (event: unknown) => void;
}

export type DeliveryResult =
  | { ok: true; beforePull: number[]; received: 2 }
  | {
      ok: false;
      beforePull: number[];
      received: number;
      reason: 'reader-threw' | 'wrong-events' | 'delivery-order';
    };

/** For sequential readers. Resolve after consuming the two-event stream. */
export function probeDelivery(
  read: (input: DeliveryInput) => PromiseLike<unknown>
): Promise<DeliveryResult>;
