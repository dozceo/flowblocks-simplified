/* Cloud encoding of a project's serializedState.
 *
 * Firestore caps a document at 1 MiB (the client guards at 850 KB), but Pro promises 6,000 blocks
 * + connections per project — about 1.25 MB of GraphIR JSON. Large states are therefore stored
 * gzip-compressed (≈10× smaller) as `gz1:<base64>`; states under COMPRESS_OVER stay plain JSON so
 * small projects remain human-readable in the console and readable by older clients.
 *
 * Only the cloud copy is encoded: the local cache, the editor and exports always hold plain JSON.
 * Uses the platform CompressionStream (browsers, Node 18+); functions/stateCodec.js is the Node
 * zlib mirror used by Cloud Functions. Both must keep the `gz1:` format identical. */
export const GZIP_PREFIX = 'gz1:';
export const COMPRESS_OVER = 256 * 1024;

async function pipe(bytes, stream) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromBase64(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export const isEncoded = (s) => typeof s === 'string' && s.startsWith(GZIP_PREFIX);

/** Plain JSON in → what the cloud document stores. */
export async function encodeState(json) {
  if (typeof json !== 'string' || json.length < COMPRESS_OVER || typeof CompressionStream === 'undefined') return json;
  const gz = await pipe(new TextEncoder().encode(json), new CompressionStream('gzip'));
  return GZIP_PREFIX + toBase64(gz);
}

/** Whatever the cloud document stores → plain JSON. Plain JSON passes through untouched. */
export async function decodeState(stored) {
  if (!isEncoded(stored)) return stored;
  const raw = await pipe(fromBase64(stored.slice(GZIP_PREFIX.length)), new DecompressionStream('gzip'));
  return new TextDecoder().decode(raw);
}
