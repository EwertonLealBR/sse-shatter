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

export type ReconnectFixture = 'silent' | 'reset' | 'bare' | 'nul';
export const reconnectCases: Readonly<Record<ReconnectFixture, string>>;
export interface ReconnectState {
  events: readonly { id: string; data: string }[];
  lastEventId: string;
}
export type ReconnectResult =
  | { ok: true; checked: number }
  | {
      ok: false;
      checked: number;
      fixture: ReconnectFixture;
      case: 'whole' | 'byte' | `split:${number}` | `prefix:${number}`;
      reason: 'event-count' | 'adapter-shape' | 'event-id' | 'event-data' | 'cursor' | 'reader-threw';
      index?: number;
    };

/** Start with an empty cursor for each read and return the committed ID at EOF. */
export function probeReconnect(
  read: (chunks: ReplayChunk[]) => ReconnectState | PromiseLike<ReconnectState>
): Promise<ReconnectResult>;
