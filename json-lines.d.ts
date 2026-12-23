export interface JsonLinesFailure {
  sample: 'multiline' | 'no-blank-line';
  eol: 'LF' | 'CRLF' | 'CR';
  first: 'whole' | `split:${number}` | 'byte';
  reason: 'extra-event' | 'wrong-value' | 'reader-threw' | 'missing-event';
  failed: number;
}

export interface JsonLinesReport {
  ok: boolean;
  checked: number;
  failures: JsonLinesFailure[];
}

type Values = Iterable<unknown> | AsyncIterable<unknown>;

/** Node.js 20+. Receives a fresh synthetic SSE response for each byte layout. */
export function probeJsonLines(
  read: (response: Response) => Values | PromiseLike<Values>
): Promise<JsonLinesReport>;
