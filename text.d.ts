import type { ReplayChunk } from './index.js';

export type TextFormat = 'chat' | 'messages';
export type TextReader = (format: TextFormat, chunks: ReplayChunk[]) =>
  readonly string[] | PromiseLike<readonly string[]>;

export interface TextReport {
  checked: number;
  failed: number;
  first?: {
    id: string;
    plan: 'whole' | 'byte' | `split:${number}`;
    reason: 'deltas' | 'reader-threw';
  };
}

export function readExample(format: TextFormat, chunks: ReplayChunk[]): string[];
/** Select 'chat', 'messages' or one exact case ID. Omit to run every case. */
export function checkText(read: TextReader, selector?: string): Promise<TextReport>;
