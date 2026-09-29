/* Node mirror of src/services/stateCodec.js for Cloud Functions: a project's cloud
 * `serializedState` is either plain JSON or `gz1:` + base64 gzip. Keep the format identical. */
import { gunzipSync } from 'node:zlib';

export const GZIP_PREFIX = 'gz1:';

export function decodeStateSync(stored) {
  if (typeof stored !== 'string' || !stored.startsWith(GZIP_PREFIX)) return stored;
  return gunzipSync(Buffer.from(stored.slice(GZIP_PREFIX.length), 'base64')).toString('utf8');
}
