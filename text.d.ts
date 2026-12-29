import type { ReplayChunk } from './index.js';

export type TextFormat = 'chat' | 'messages';
export type TextReader = (format: TextFormat, chunks: ReplayChunk[]) =>
  readonly string[] | PromiseLike<readonly string[]>;

export type TextPlan = 'whole' | 'byte' | `split:${number}`;

export interface TextReport {
  checked: number;
  failed: number;
  first?: {
    id: string;
    plan: TextPlan;
    reason: 'deltas' | 'reader-threw';
  };
}

export function readExample(format: TextFormat, chunks: ReplayChunk[]): string[];
/** Select a format or case ID. A plan requires an exact ID. 'splits' runs all two-chunk splits. */
export function checkText(read: TextReader, selector?: string, plan?: TextPlan | 'splits'): Promise<TextReport>;
