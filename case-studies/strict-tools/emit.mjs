import { samples } from './cases.mjs';
for (const { id, plan, chunks } of samples()) {
  console.log(JSON.stringify({ id, plan, chunks: chunks.map(c => Buffer.from(c).toString('base64')) }));
}
