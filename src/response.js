// These fixtures provide fresh, nonempty chunks with independent buffers.
// Byte streams support Fetch BYOB readers and transfer each buffer on enqueue.
export function responseForChunks(chunks) {
  let index = 0;
  const body = new ReadableStream({
    type: 'bytes',
    // Queuing everything in start() lets one large BYOB read erase the split.
    pull(controller) {
      controller.enqueue(chunks[index++]);
      if (index === chunks.length) controller.close();
    },
  });
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}
