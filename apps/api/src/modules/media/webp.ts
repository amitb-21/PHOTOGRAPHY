/** WebP files start with 'RIFF' <4-byte size> 'WEBP'. */
export function isWebpHeader(b: Uint8Array): boolean {
  if (b.length < 12) return false;
  const at = (o: number, s: string) => [...s].every((ch, i) => b[o + i] === ch.charCodeAt(0));
  return at(0, 'RIFF') && at(8, 'WEBP');
}

export type Peeked = { ok: true; stream: ReadableStream<Uint8Array> } | { ok: false };

/**
 * Reads only as many chunks as needed to see the first 12 bytes, checks them, and returns a stream that replays
 * those chunks followed by the rest of the body. The body is never buffered whole.
 */
export async function peekWebp(body: ReadableStream<Uint8Array>): Promise<Peeked> {
  const reader = body.getReader();
  const head: Uint8Array[] = [];
  let got = 0;
  while (got < 12) {
    const { done, value } = await reader.read();
    if (done) break;
    head.push(value);
    got += value.byteLength;
  }
  const first = new Uint8Array(Math.min(got, 12));
  let off = 0;
  for (const chunk of head) {
    const take = Math.min(chunk.byteLength, first.length - off);
    if (take > 0) first.set(chunk.subarray(0, take), off);
    off += take;
    if (off >= first.length) break;
  }
  if (!isWebpHeader(first)) {
    await reader.cancel().catch(() => undefined);
    return { ok: false };
  }
  const replay = [...head];
  return {
    ok: true,
    stream: new ReadableStream<Uint8Array>({
      async pull(controller) {
        const next = replay.shift();
        if (next) return controller.enqueue(next);
        const { done, value } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      cancel: (reason) => reader.cancel(reason),
    }),
  };
}
