import type { ApprovedPayload, CloudGrant } from './types';
import { LIMITS } from './types';
import type { GrantState } from './routing';
import { payloadDigest } from './canonical';

export interface GrantCheckInput {
  grant: CloudGrant | null;
  /** SHA-256 of the canonical bytes of the payload that will actually be sent. */
  currentPayloadSha256: string;
  payload: Pick<ApprovedPayload, 'payload_id' | 'input_id' | 'input_revision' | 'scope'>;
  /** Latest revision of the input the user is looking at now. */
  currentInputRevision: number;
  purpose: CloudGrant['purpose'];
  mode: CloudGrant['allowed_mode'];
  now: Date;
}

export function evaluateGrant(i: GrantCheckInput): GrantState {
  const g = i.grant;
  if (!g) return 'none';
  if (!Number.isSafeInteger(i.currentInputRevision)) return 'invalid';
  if (g.status === 'revoked') return 'revoked';
  if (g.status === 'expired') return 'expired';
  if (g.status !== 'unused') return 'used';
  if (i.payload.input_revision !== i.currentInputRevision || g.input_revision !== i.currentInputRevision) return 'stale_revision';
  if (g.input_id !== i.payload.input_id || g.payload_id !== i.payload.payload_id || g.payload_sha256 !== i.currentPayloadSha256) return 'digest_mismatch';
  if (g.scope !== i.payload.scope || g.purpose !== i.purpose || g.allowed_mode !== i.mode) return 'purpose_mismatch';
  const created = Date.parse(g.created_at), expiry = Date.parse(g.expires_at), now = i.now.getTime();
  if (!Number.isFinite(created) || !Number.isFinite(expiry) || expiry <= created) return 'invalid';
  if (now >= expiry) return 'expired';
  if (now < created) return 'invalid';
  return 'valid';
}

export async function issueGrant(payload: ApprovedPayload, purpose: CloudGrant['purpose'], now: Date, id: string): Promise<CloudGrant> {
  return {
    grant_id: id,
    payload_id: payload.payload_id,
    input_id: payload.input_id,
    input_revision: payload.input_revision,
    payload_sha256: await payloadDigest(payload),
    scope: payload.scope,
    purpose,
    allowed_mode: purpose === 'deeper_explanation' ? 'only_in_cloud' : 'prefer_on_device',
    created_at: now.toISOString(),
    expires_at: new Date(now.getTime() + LIMITS.grantLifetimeMs).toISOString(),
    status: 'unused',
  };
}

export type ClaimResult = { ok: true; grant: CloudGrant } | { ok: false; state: GrantState | 'missing_input_revision' };

/** Storage contract: claim() must be atomic across tabs (single transaction). */
export interface GrantStore {
  put(g: CloudGrant): Promise<void>;
  get(id: string): Promise<CloudGrant | null>;
  setInputRevision(inputId: string, revision: number): Promise<void>;
  revoke(id: string): Promise<void>;
  complete(id: string, status: 'completed' | 'unknown'): Promise<void>;
  claim(id: string, check: Omit<GrantCheckInput, 'grant' | 'currentInputRevision'>): Promise<ClaimResult>;
}

/** Test/in-memory store with the same transactional semantics (single-threaded). */
export class MemoryGrantStore implements GrantStore {
  private grants = new Map<string, CloudGrant>();
  private revs = new Map<string, number>();
  async put(g: CloudGrant) { this.grants.set(g.grant_id, structuredClone(g)); }
  async get(id: string) { const g = this.grants.get(id); return g ? structuredClone(g) : null; }
  async setInputRevision(i: string, r: number) { this.revs.set(i, r); }
  async revoke(id: string) { const g = this.grants.get(id); if (g && g.status === 'unused') g.status = 'revoked'; }
  async complete(id: string, status: 'completed' | 'unknown') { const g = this.grants.get(id); if (g && g.status === 'claimed') g.status = status; }
  async claim(id: string, check: Omit<GrantCheckInput, 'grant' | 'currentInputRevision'>): Promise<ClaimResult> {
    const g = this.grants.get(id) ?? null;
    const rev = this.revs.get(check.payload.input_id);
    if (rev === undefined) return { ok: false, state: 'missing_input_revision' };
    const state = evaluateGrant({ ...check, grant: g, currentInputRevision: rev });
    if (state !== 'valid' || !g) return { ok: false, state };
    g.status = 'claimed';
    return { ok: true, grant: structuredClone(g) };
  }
}

/** IndexedDB store: claim runs read-check-write inside ONE readwrite transaction (no awaits on non-IDB work). */
export class IdbGrantStore implements GrantStore {
  constructor(private dbp: Promise<IDBDatabase>) {}
  static open(name = 'claimback-grants', factory: IDBFactory = indexedDB): IdbGrantStore {
    return new IdbGrantStore(new Promise((res, rej) => {
      const r = factory.open(name, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('grants', { keyPath: 'grant_id' }); r.result.createObjectStore('revisions'); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    }));
  }
  private async tx<T>(mode: IDBTransactionMode, fn: (t: IDBTransaction, done: (v: T) => void) => void): Promise<T> {
    const db = await this.dbp;
    return new Promise<T>((resolve, reject) => {
      const t = db.transaction(['grants', 'revisions'], mode);
      let out: T;
      fn(t, (v) => { out = v; });
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }
  put(g: CloudGrant) { return this.tx<void>('readwrite', (t) => { t.objectStore('grants').put(g); }); }
  get(id: string) { return this.tx<CloudGrant | null>('readonly', (t, done) => { const r = t.objectStore('grants').get(id); r.onsuccess = () => done((r.result as CloudGrant) ?? null); }); }
  setInputRevision(i: string, r: number) { return this.tx<void>('readwrite', (t) => { t.objectStore('revisions').put(r, i); }); }
  revoke(id: string) {
    return this.tx<void>('readwrite', (t) => {
      const s = t.objectStore('grants'); const r = s.get(id);
      r.onsuccess = () => { const g = r.result as CloudGrant | undefined; if (g && g.status === 'unused') { g.status = 'revoked'; s.put(g); } };
    });
  }
  complete(id: string, status: 'completed' | 'unknown') {
    return this.tx<void>('readwrite', (t) => {
      const s = t.objectStore('grants'); const r = s.get(id);
      r.onsuccess = () => { const g = r.result as CloudGrant | undefined; if (g && g.status === 'claimed') { g.status = status; s.put(g); } };
    });
  }
  claim(id: string, check: Omit<GrantCheckInput, 'grant' | 'currentInputRevision'>) {
    return this.tx<ClaimResult>('readwrite', (t, done) => {
      const gs = t.objectStore('grants'), rs = t.objectStore('revisions');
      const gr = gs.get(id);
      gr.onsuccess = () => {
        const rr = rs.get(check.payload.input_id);
        rr.onsuccess = () => {
          const g = (gr.result as CloudGrant | undefined) ?? null;
          if (rr.result === undefined) return done({ ok: false, state: 'missing_input_revision' });
          const state = evaluateGrant({ ...check, grant: g, currentInputRevision: rr.result as number });
          if (state !== 'valid' || !g) return done({ ok: false, state });
          g.status = 'claimed'; gs.put(g);
          done({ ok: true, grant: { ...g } });
        };
      };
    });
  }
}
