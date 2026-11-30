/** claimback-json-v2: UTF-8, sorted keys, compact separators, no NaN/Infinity, safe integers only. */
export const CANON_VERSION = 'claimback-json-v2';

function ser(v: unknown): string {
  if (v === null) return 'null';
  switch (typeof v) {
    case 'string': return JSON.stringify(v);
    case 'boolean': return v ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(v)) throw new Error('non-finite number');
      if (!Number.isInteger(v) || !Number.isSafeInteger(v)) throw new Error('only safe integers allowed');
      return String(v);
    case 'object': {
      if (Array.isArray(v)) return '[' + v.map(ser).join(',') + ']';
      const o = v as Record<string, unknown>;
      const keys = Object.keys(o).filter((k) => o[k] !== undefined).sort(cmpCodePoint);
      return '{' + keys.map((k) => JSON.stringify(k) + ':' + ser(o[k])).join(',') + '}';
    }
    default: throw new Error('unsupported value ' + typeof v);
  }
}
/** Python sorts by code point; JS default sorts by UTF-16 units. Match Python. */
function cmpCodePoint(a: string, b: string): number {
  const A = Array.from(a), B = Array.from(b);
  for (let i = 0; i < Math.min(A.length, B.length); i++) {
    const d = A[i]!.codePointAt(0)! - B[i]!.codePointAt(0)!;
    if (d) return d;
  }
  return A.length - B.length;
}
export function canonicalString(v: unknown): string { return ser(v); }
export function canonicalBytes(v: unknown): Uint8Array { return new TextEncoder().encode(ser(v)); }

export function hex(buf: ArrayBuffer | Uint8Array): string {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(u, (b) => b.toString(16).padStart(2, '0')).join('');
}
export async function sha256Bytes(bytes: Uint8Array | ArrayBuffer): Promise<string> {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return hex(await crypto.subtle.digest('SHA-256', u as unknown as BufferSource));
}
export async function sha256Text(text: string): Promise<string> { return sha256Bytes(new TextEncoder().encode(text)); }
export async function payloadDigest(payload: unknown): Promise<string> { return sha256Bytes(canonicalBytes(payload)); }
