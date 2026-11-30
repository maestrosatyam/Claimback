import type { ApprovedPayload, CloudGrant } from './types';
import { LIMITS } from './types';
import { payloadDigest, sha256Bytes } from './canonical';
import { sniffImage } from './input';
import type { GrantStore } from './grants';
import type { GrantState } from './routing';

export type DispatchBlock = GrantState | 'missing_input_revision' | 'blob_missing' | 'blob_mismatch' | 'blob_invalid' | 'blob_unexpected' | 'session_quota' | 'forbidden_original_field';

export type DispatchOutcome<T> =
  | { sent: false; blocked: DispatchBlock }
  | { sent: true; ok: true; value: T; grantId: string }
  | { sent: true; ok: false; error: unknown; grantId: string; outcomeKnown: boolean };

export interface DispatchArgs<T> {
  store: GrantStore;
  grantId: string;
  payload: ApprovedPayload;
  /** Exact bytes that will go out; must hash to payload.approved_image.content_sha256. */
  blob: Uint8Array | null;
  purpose: CloudGrant['purpose'];
  mode: CloudGrant['allowed_mode'];
  now: Date;
  quota: { used: number };
  send: (a: { payload: ApprovedPayload; blob: Uint8Array | null; signal: AbortSignal }) => Promise<T>;
  signal?: AbortSignal;
}

const ORIGINAL_FIELDS = ['unreviewed_text', 'original_text', 'original_image', 'raw', 'source_text', 'original'];

/**
 * The single gate in front of any cloud-capable call. Everything is recomputed from the actual outbound
 * content (payload JSON + blob bytes) at dispatch time, then the grant is claimed atomically.
 * After a successful claim the request may be in flight: revoke() cannot recall it, and a lost response
 * is reported as `outcomeKnown: false` rather than retried automatically.
 */
export async function dispatchApproved<T>(a: DispatchArgs<T>): Promise<DispatchOutcome<T>> {
  const p = a.payload as unknown as Record<string, unknown>;
  if (ORIGINAL_FIELDS.some((k) => k in p)) return { sent: false, blocked: 'forbidden_original_field' };
  if (a.quota.used >= LIMITS.maxCloudCallsPerSession) return { sent: false, blocked: 'session_quota' };
  const m = a.payload.approved_image;
  if (m) {
    if (!a.blob) return { sent: false, blocked: 'blob_missing' };
    const h = sniffImage(a.blob);
    if (!h || h.mime !== m.mime_type || h.width !== m.width || h.height !== m.height) return { sent: false, blocked: 'blob_invalid' };
    if ((await sha256Bytes(a.blob)) !== m.content_sha256) return { sent: false, blocked: 'blob_mismatch' };
  } else if (a.blob) return { sent: false, blocked: 'blob_unexpected' };
  const digest = await payloadDigest(a.payload);
  const claim = await a.store.claim(a.grantId, { currentPayloadSha256: digest, payload: a.payload, purpose: a.purpose, mode: a.mode, now: a.now });
  if (!claim.ok) return { sent: false, blocked: claim.state };
  a.quota.used++;
  const ctl = new AbortController();
  a.signal?.addEventListener('abort', () => ctl.abort());
  try {
    const value = await a.send({ payload: a.payload, blob: a.blob, signal: ctl.signal });
    await a.store.complete(a.grantId, 'completed');
    return { sent: true, ok: true, value, grantId: a.grantId };
  } catch (error) {
    // Network failures may hide whether the provider processed the request.
    await a.store.complete(a.grantId, 'unknown');
    return { sent: true, ok: false, error, grantId: a.grantId, outcomeKnown: false };
  }
}
