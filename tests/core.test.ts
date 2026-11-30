import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { canonicalString, payloadDigest, sha256Bytes } from '../src/core/canonical';
import { locateQuote, verifySpan, cpLength, sliceCp } from '../src/core/evidence';
import { route, type Scope, type Intent, type DeviceState, type Network, type GrantState } from '../src/core/routing';
import { evaluateGrant, issueGrant, MemoryGrantStore, IdbGrantStore } from '../src/core/grants';
import { dispatchApproved } from '../src/core/dispatch';
import { buildApprovedDraft, buildApprovedSourceImage, buildApprovedSourceText, maskText, suggestMasks } from '../src/core/payload';
import { ResultSlot } from '../src/core/session';
import { checkImage, checkText, relevantWindow, sniffImage } from '../src/core/input';
import { indexedDB as fakeIdb } from 'fake-indexeddb';
import type { ApprovedPayload } from '../src/core/types';

const CANARY = 'PRIVATE_TEST_REF_A19';
const payload: ApprovedPayload = buildApprovedDraft({ inputId: 'input_demo', inputRevision: 1, payloadId: 'payload_demo', claimKind: 'flight_disruption', draftText: 'Dear [Company name], my flight was delayed.', tone: 'neutral' });
const T0 = new Date('2026-11-26T10:01:00Z');

describe('canonicalisation', () => {
  it('sorts keys by code point, compact, rejects floats', () => {
    expect(canonicalString({ b: 1, a: [true, null, 'é'], '\u{1F600}': 2, '～': 3 })).toBe('{"a":[true,null,"é"],"b":1,"～":3,"😀":2}');
    expect(() => canonicalString({ a: 1.5 })).toThrow(); expect(() => canonicalString({ a: NaN })).toThrow();
  });
  it('changing any approved byte changes the digest', async () => { expect(await payloadDigest({ ...payload, approved_text: payload.approved_text + ' ' })).not.toBe(await payloadDigest(payload)); });
});
describe('evidence helpers', () => {
  it('code points, not UTF-16 units', () => { const s = 'Hi 😀 pay now'; const l = locateQuote(s, 'pay now')!; expect(l.start).toBe(5); expect(sliceCp(s, l.start, l.end)).toBe('pay now'); expect(cpLength(s)).toBe(s.length - 1); expect(verifySpan(s, { start: 5, end: 12, quote: 'pay now' })).toBe(true); });
  it('no paraphrase matches', () => { expect(locateQuote('Pay INR 25 now', 'pay inr 25')).toBeNull(); });
});
describe('routing', () => {
  it('never dispatches an unreviewed original to the cloud (exhaustive 405 combos)', () => {
    let n = 0;
    for (const intent of ['private_check', 'hybrid_check', 'deeper_explanation'] as Intent[]) for (const device of ['available', 'downloadable', 'downloading', 'unavailable', 'unknown'] as DeviceState[]) for (const network of ['online', 'offline', 'unknown'] as Network[]) for (const grant of ['none', 'valid', 'expired', 'revoked', 'used', 'stale_revision', 'digest_mismatch', 'purpose_mismatch', 'invalid'] as GrantState[]) {
      const d = route({ scope: 'unreviewed_input', intent, device, network, grant }); n++;
      if (d.dispatchAllowed) expect(d.sdkMode).toBe('only_on_device'); expect(d.sdkMode).not.toBe('prefer_on_device'); expect(d.sdkMode).not.toBe('only_in_cloud');
    }
    expect(n).toBe(405);
  });
  it('cloud modes require a valid grant and a connection', () => {
    for (const scope of ['approved_draft', 'approved_source'] as Scope[]) for (const grant of ['none', 'expired', 'revoked', 'used', 'stale_revision', 'digest_mismatch', 'purpose_mismatch', 'invalid'] as GrantState[]) for (const device of ['unavailable', 'unknown', 'downloadable', 'downloading'] as DeviceState[]) {
      expect(route({ scope, intent: 'hybrid_check', device, network: 'online', grant }).dispatchAllowed).toBe(false);
      expect(route({ scope, intent: 'deeper_explanation', device, network: 'online', grant }).dispatchAllowed).toBe(false);
    }
    expect(route({ scope: 'approved_draft', intent: 'deeper_explanation', device: 'available', network: 'offline', grant: 'valid' }).dispatchAllowed).toBe(false);
    expect(route({ scope: 'approved_draft', intent: 'deeper_explanation', device: 'available', network: 'online', grant: 'valid' }).sdkMode).toBe('only_in_cloud');
  });
});
describe('grants', () => {
  it('valid, then each binding failure', async () => {
    const g = await issueGrant(payload, 'deeper_explanation', T0, 'grant_1'); const digest = await payloadDigest(payload);
    const base = { grant: g, currentPayloadSha256: digest, payload, currentInputRevision: 1, purpose: 'deeper_explanation' as const, mode: 'only_in_cloud' as const, now: T0 };
    expect(evaluateGrant(base)).toBe('valid'); expect(evaluateGrant({ ...base, grant: null })).toBe('none');
    expect(evaluateGrant({ ...base, currentInputRevision: 2 })).toBe('stale_revision'); expect(evaluateGrant({ ...base, currentPayloadSha256: 'a'.repeat(64) })).toBe('digest_mismatch');
    expect(evaluateGrant({ ...base, purpose: 'hybrid_check' })).toBe('purpose_mismatch'); expect(evaluateGrant({ ...base, mode: 'prefer_on_device' })).toBe('purpose_mismatch');
    expect(evaluateGrant({ ...base, now: new Date(T0.getTime() + 5 * 60_000) })).toBe('expired'); expect(evaluateGrant({ ...base, grant: { ...g, status: 'revoked' } })).toBe('revoked'); expect(evaluateGrant({ ...base, grant: { ...g, status: 'claimed' } })).toBe('used');
  });
  for (const [name, mk] of [['memory', () => new MemoryGrantStore()], ['indexeddb', () => IdbGrantStore.open('t' + Math.random(), fakeIdb as unknown as IDBFactory)]] as const) {
    it(`${name}: exactly one of two concurrent claims wins; revoke-after-claim does not recall`, async () => {
      const s = mk(); const g = await issueGrant(payload, 'deeper_explanation', T0, 'grant_2'); await s.put(g); await s.setInputRevision('input_demo', 1);
      const chk = { currentPayloadSha256: await payloadDigest(payload), payload, purpose: 'deeper_explanation' as const, mode: 'only_in_cloud' as const, now: T0 };
      const [a, b] = await Promise.all([s.claim('grant_2', chk), s.claim('grant_2', chk)]);
      expect([a.ok, b.ok].filter(Boolean).length).toBe(1); await s.revoke('grant_2'); expect((await s.get('grant_2'))!.status).toBe('claimed');
    });
    it(`${name}: revoke before claim blocks; revision bump invalidates`, async () => {
      const s = mk(); const g = await issueGrant(payload, 'deeper_explanation', T0, 'grant_3'); await s.put(g); await s.setInputRevision('input_demo', 1);
      const chk = { currentPayloadSha256: await payloadDigest(payload), payload, purpose: 'deeper_explanation' as const, mode: 'only_in_cloud' as const, now: T0 };
      await s.revoke('grant_3'); expect(await s.claim('grant_3', chk)).toEqual({ ok: false, state: 'revoked' });
      await s.put(await issueGrant(payload, 'deeper_explanation', T0, 'grant_4')); await s.setInputRevision('input_demo', 2);
      expect(await s.claim('grant_4', chk)).toEqual({ ok: false, state: 'stale_revision' });
    });
  }
});

async function setup(p: ApprovedPayload = payload, purpose: 'hybrid_check' | 'deeper_explanation' = 'deeper_explanation') { const s = new MemoryGrantStore(); await s.put(await issueGrant(p, purpose, T0, 'grant_x')); await s.setInputRevision(p.input_id, p.input_revision); return s; }
const common = { grantId: 'grant_x', blob: null, purpose: 'deeper_explanation' as const, mode: 'only_in_cloud' as const, now: T0 };
describe('dispatchApproved (test send callback)', () => {
  it('sends the approved payload once; outbound has no canary; reuse blocked; quota counted', async () => {
    const s = await setup(); const seen: string[] = []; const quota = { used: 0 };
    const out = await dispatchApproved({ ...common, store: s, payload, quota, send: async ({ payload: p }) => { seen.push(JSON.stringify(p)); return 'ok'; } });
    expect(out.sent && out.ok).toBe(true); expect(seen[0]).not.toContain(CANARY);
    expect(await dispatchApproved({ ...common, store: s, payload, quota, send: async () => 'dup' })).toEqual({ sent: false, blocked: 'used' }); expect(quota.used).toBe(1);
  });
  it('blocks edited payload, stale revision, expiry, wrong purpose', async () => {
    const s = await setup(); const send = async () => 'x'; const quota = { used: 0 };
    expect(await dispatchApproved({ ...common, store: s, payload: { ...payload, approved_text: 'sneaky' }, quota, send })).toEqual({ sent: false, blocked: 'digest_mismatch' });
    await s.setInputRevision('input_demo', 2); expect(await dispatchApproved({ ...common, store: s, payload, quota, send })).toEqual({ sent: false, blocked: 'stale_revision' });
    await s.setInputRevision('input_demo', 1);
    expect(await dispatchApproved({ ...common, store: s, payload, quota, send, now: new Date(T0.getTime() + 301_000) })).toEqual({ sent: false, blocked: 'expired' });
    expect(await dispatchApproved({ ...common, store: s, payload, quota, send, purpose: 'hybrid_check', mode: 'prefer_on_device' })).toEqual({ sent: false, blocked: 'purpose_mismatch' });
    expect(quota.used).toBe(0);
  });
  it('rejects original-content fields; enforces session quota', async () => {
    const s = await setup();
    expect(await dispatchApproved({ ...common, store: s, payload: { ...payload, original_text: CANARY } as unknown as ApprovedPayload, quota: { used: 0 }, send: async () => 1 })).toEqual({ sent: false, blocked: 'forbidden_original_field' });
    expect(await dispatchApproved({ ...common, store: s, payload, quota: { used: 12 }, send: async () => 1 })).toEqual({ sent: false, blocked: 'session_quota' });
  });
  it('failed send is outcome-unknown and grant cannot be reused', async () => {
    const s = await setup(); const out = await dispatchApproved({ ...common, store: s, payload, quota: { used: 0 }, send: async () => { throw new Error('network lost'); } });
    expect(out.sent && !out.ok && out.outcomeKnown).toBe(false); expect((await s.get('grant_x'))!.status).toBe('unknown');
    expect(await dispatchApproved({ ...common, store: s, payload, quota: { used: 0 }, send: async () => 1 })).toEqual({ sent: false, blocked: 'used' });
  });
  it('image blob: substituted bytes blocked before claim; matching bytes pass (PNG fixtures)', async () => {
    const redacted = new Uint8Array(readFileSync('tests/fixtures/screenshot_b_redacted.png')), original = new Uint8Array(readFileSync('tests/fixtures/screenshot_b.png'));
    const p = buildApprovedSourceImage({ inputId: 'input_demo', inputRevision: 1, payloadId: 'payload_img', claimKind: 'order_not_delivered', manifest: { blob_id: 'blob_a', content_sha256: await sha256Bytes(redacted), mime_type: 'image/png', width: 760, height: 600 } });
    const s = await setup(p, 'hybrid_check'); const c = { ...common, purpose: 'hybrid_check' as const, mode: 'prefer_on_device' as const };
    expect(await dispatchApproved({ ...c, store: s, payload: p, blob: original, quota: { used: 0 }, send: async () => 1 })).toEqual({ sent: false, blocked: 'blob_mismatch' });
    expect(await dispatchApproved({ ...c, store: s, payload: p, blob: null, quota: { used: 0 }, send: async () => 1 })).toEqual({ sent: false, blocked: 'blob_missing' });
    expect(await dispatchApproved({ ...c, store: s, payload: p, blob: new Uint8Array([1, 2, 3]), quota: { used: 0 }, send: async () => 1 })).toEqual({ sent: false, blocked: 'blob_invalid' });
    const ok = await dispatchApproved({ ...c, store: s, payload: p, blob: redacted, quota: { used: 0 }, send: async (a) => a.blob!.length }); expect(ok.sent && ok.ok).toBe(true);
  });
});
describe('payload builders', () => {
  it('maskText returns a new string; suggestions find email/phone/long numbers/refs', () => {
    expect(maskText('call me at 12345 now', [{ start: 11, end: 16 }])).toBe('call me at [hidden] now');
    const t = 'Ref: PNR ABC123 mail ' + ['a.b', 'x.org'].join('@') + ' tel +34 600 111 222 card 4111111111111111';
    const labels = suggestMasks(t).map((s) => s.label); expect(labels).toEqual(expect.arrayContaining(['email address', 'phone number', 'long number (card/account)', 'booking reference']));
  });
  it('text payload carries only the reviewed text', () => { const p = buildApprovedSourceText({ inputId: 'i', inputRevision: 1, payloadId: 'p', claimKind: 'faulty_goods', reviewedText: 'reviewed' }); expect(JSON.stringify(p)).not.toContain(CANARY); expect(p.approved_image).toBeNull(); });
});
describe('late results', () => {
  it('older revision is historical, never current', () => {
    const slot = new ResultSlot<string>(); slot.setRevision('i', 1, 'v'); slot.setRevision('i', 2, 'v');
    expect(slot.offer({ inputId: 'i', revision: 1, policyVersion: 'v', value: 'old', at: '' })).toBe(false); expect(slot.current).toBeNull();
    expect(slot.offer({ inputId: 'i', revision: 2, policyVersion: 'v', value: 'new', at: '' })).toBe(true);
  });
});
describe('long documents', () => {
  it('relevantWindow keeps the dates/amounts lines within the budget, in original order, and is identity when short', () => {
    const noise = Array.from({ length: 400 }, (_, i) => `Legal footer line number ${i} about terms and conditions and privacy`).join('\n');
    const text = `${noise}\nYour flight MAD to ATH was cancelled on 12 Nov 2026.\n${noise}\nTotal paid: €189,00\n${noise}`;
    const w = relevantWindow(text, 6000); expect(Array.from(w).length).toBeLessThanOrEqual(6000); expect(w).toContain('cancelled on 12 Nov 2026'); expect(w.indexOf('cancelled')).toBeLessThan(w.indexOf('Total paid'));
    expect(relevantWindow('short text', 6000)).toBe('short text');
  });
});
describe('input limits', () => {
  it('text limit with no silent truncation; real PNG header; fake and oversize rejected', () => {
    expect(checkText('a'.repeat(6001), 6000).ok).toBe(false); expect(checkText('a'.repeat(6001)).ok).toBe(true); expect(checkText('a'.repeat(200_001)).ok).toBe(false); expect(checkText('  ').ok).toBe(false);
    const png = new Uint8Array(readFileSync('tests/fixtures/screenshot_a.png')); expect(sniffImage(png)).toEqual({ mime: 'image/png', width: 760, height: 600 }); expect(checkImage(png).ok).toBe(true);
    expect(checkImage(new TextEncoder().encode('<svg onload=alert(1)>')).ok).toBe(false); expect(checkImage(new Uint8Array(5 * 1024 * 1024)).ok).toBe(false);
  });
});
