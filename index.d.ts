export type Input = string | Uint8Array;
/** Owned bytes. Uint8Array.of also works with TypeScript versions before generic typed arrays. */
export type ReplayChunk = ReturnType<typeof Uint8Array.of>;
export type Plan = 'whole' | 'byte' | 'utf8' | 'crlf' |
  `pair:${number},${number}` |
  `seed:${number}` | `split:${number}` | `prefix:${number}` | `prefix:${number}@split:${number}`;
export type Fixture = 'delta' | 'tool' | 'edges' | 'cutoff' | 'malformed';
export interface SSEEvent {
  data: string;
  event: string;
  id: string;
}
export type Adapter<T = string> =
  (chunks: ReplayChunk[]) => readonly T[] | PromiseLike<readonly T[]>;
export type Options = { isolate?: boolean } & (
  | { only: Plan; seed?: never; trials?: never; allCuts?: never; allPairs?: never }
  | { only?: never; seed?: number; trials?: number; allCuts?: boolean; allPairs?: false }
  | { only?: never; seed?: never; trials?: never; allCuts?: never; allPairs: boolean }
);
export type Result =
  | { ok: true; checked: number }
  | ({
      ok: false;
      checked: number;
      case: Plan;
      chunks: number;
      isolation?: { checked: number; match?: Plan };
    } & (
      | { reason: 'adapter-threw' }
      | { reason: 'adapter-shape'; index?: number; field?: keyof SSEEvent }
      | { reason: 'value'; index: number; field: keyof SSEEvent; offset: number }
      | { reason: 'count'; index: number; expected: number; actual: number }
    ));
export const fixtures: readonly Fixture[];
export function fixture(name?: Fixture): string;
export function check(parser: Adapter, input: Input,
  options?: Options & { events?: false }): Promise<Result>;
export function check(parser: Adapter<SSEEvent>, input: Input,
  options: Options & { events: true }): Promise<Result>;
export function replay(input: Input, plan: Plan): ReplayChunk[];
export function reference(input: Input): SSEEvent[];
