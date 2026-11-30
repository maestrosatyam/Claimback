import type { ApprovedPayload, ImageManifest } from './types';
import { cps } from './evidence';

export interface Range { start: number; end: number }

/** Replace code point ranges with a fixed marker. Returns a NEW string; the original is untouched. */
export function maskText(text: string, ranges: Range[]): string {
  const c = cps(text); const out: string[] = []; let i = 0;
  for (const r of [...ranges].filter((x) => x.end > x.start).sort((a, b) => a.start - b.start)) {
    if (r.start > i) out.push(c.slice(i, r.start).join(''));
    if (r.end > i) out.push('[hidden]');
    i = Math.max(i, r.end);
  }
  out.push(c.slice(i).join(''));
  return out.join('');
}

/** Default suggestions the user can accept/undo. Not an anonymity guarantee: names and addresses are NOT detected. */
const PATTERNS: [string, RegExp][] = [
  ['email address', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  ['phone number', /\+?\d[\d\s().-]{7,}\d/g],
  ['long number (card/account)', /\b\d{9,}\b/g],
  ['booking reference', /\b(?:PNR|booking (?:ref(?:erence)?|code)|confirmation (?:no|number|code)|order (?:no|number|id))[:#\s-]*[A-Z0-9-]{5,}\b/gi],
];
export function suggestMasks(text: string): { label: string; start: number; end: number }[] {
  const out: { label: string; start: number; end: number }[] = [];
  for (const [label, re] of PATTERNS) {
    for (const m of text.matchAll(re)) {
      const startUtf16 = m.index ?? 0;
      const start = cps(text.slice(0, startUtf16)).length;
      out.push({ label, start, end: start + cps(m[0]).length });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

export function buildApprovedSourceText(o: { inputId: string; inputRevision: number; payloadId: string; claimKind: string; reviewedText: string }): ApprovedPayload {
  return { schema_version: '3.0', payload_id: o.payloadId, input_id: o.inputId, input_revision: o.inputRevision, scope: 'approved_source', claim_kind: o.claimKind, approved_text: o.reviewedText, approved_image: null, tone: null };
}
export function buildApprovedSourceImage(o: { inputId: string; inputRevision: number; payloadId: string; claimKind: string; manifest: ImageManifest }): ApprovedPayload {
  return { schema_version: '3.0', payload_id: o.payloadId, input_id: o.inputId, input_revision: o.inputRevision, scope: 'approved_source', claim_kind: o.claimKind, approved_text: null, approved_image: o.manifest, tone: null };
}
export function buildApprovedDraft(o: { inputId: string; inputRevision: number; payloadId: string; claimKind: string; draftText: string; tone: 'neutral' | 'firm' }): ApprovedPayload {
  return { schema_version: '3.0', payload_id: o.payloadId, input_id: o.inputId, input_revision: o.inputRevision, scope: 'approved_draft', claim_kind: o.claimKind, approved_text: o.draftText, approved_image: null, tone: o.tone };
}
