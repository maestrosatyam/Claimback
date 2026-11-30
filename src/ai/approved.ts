// APPROVED HYBRID/CLOUD PATH. Reached only through core/dispatch.ts after an atomic grant claim.
import type { ApprovedPayload, InferenceRecord } from '../core/types';
import { LIMITS } from '../core/types';
import { payloadDigest } from '../core/canonical';
import type { ClaimKind } from '../claims/types';
import { ExtractionSchemaError, parseExtraction, validateExtraction, type Extracted } from '../claims/extract';
import { validatePolish } from '../claims/draft';
import { b64, generate, makeModel } from './engine';
import { DOC_WRAP, EXTRACT_JSON_SCHEMA, EXTRACT_SCHEMA, EXTRACT_SYSTEM, IMAGE_PROMPT, POLISH_JSON_SCHEMA, POLISH_SCHEMA, POLISH_SYSTEM, REPAIR } from './prompts';

export class PolishRejected extends Error { name = 'PolishRejected'; }

/** approved_source: reviewed text or redacted image. PREFER_ON_DEVICE, so a ready local model is still used. */
export async function extractApproved(p: ApprovedPayload, blob: Uint8Array | null, signal?: AbortSignal): Promise<{ fields: Extracted[]; records: InferenceRecord[] }> {
  if (p.scope !== 'approved_source') throw new Error('wrong scope');
  const kind = p.claim_kind as ClaimKind;
  const model = makeModel('prefer_on_device', EXTRACT_SYSTEM(kind), EXTRACT_SCHEMA, EXTRACT_JSON_SCHEMA);
  const sha = await payloadDigest(p); const records: InferenceRecord[] = [];
  for (let i = 0; i <= LIMITS.maxSchemaRepairs; i++) {
    const parts = p.approved_image && blob ? [IMAGE_PROMPT + (i ? REPAIR : ''), { inlineData: { mimeType: p.approved_image.mime_type, data: b64(blob) } }] : [DOC_WRAP(p.approved_text ?? '') + (i ? REPAIR : '')];
    const run = await generate(model, 'prefer_on_device', parts, sha, signal);
    records.push(run.record);
    try { return { fields: validateExtraction(parseExtraction(run.text, kind), p.approved_image ? { kind: 'image' } : { kind: 'text', text: p.approved_text ?? '' }), records }; }
    catch (e) { if (!(e instanceof ExtractionSchemaError) || i === LIMITS.maxSchemaRepairs) throw e; }
  }
  throw new ExtractionSchemaError('unreachable');
}

/** approved_draft: template with placeholders. ONLY_IN_CLOUD. Output must pass the fact-preservation check or it is discarded. */
export async function polishApproved(p: ApprovedPayload, signal?: AbortSignal): Promise<{ text: string; records: InferenceRecord[] }> {
  if (p.scope !== 'approved_draft' || p.approved_image !== null || !p.approved_text) throw new Error('wrong scope');
  const model = makeModel('only_in_cloud', POLISH_SYSTEM, POLISH_SCHEMA, POLISH_JSON_SCHEMA);
  const run = await generate(model, 'only_in_cloud', [`Tone: ${p.tone}\n\nMessage (data):\n${p.approved_text}`], await payloadDigest(p), signal);
  let text: string;
  try { text = (JSON.parse(run.text) as { text?: unknown }).text as string; if (typeof text !== 'string') throw 0; } catch { throw new PolishRejected('not valid JSON'); }
  const v = validatePolish(p.approved_text, text);
  if (!v.ok) throw new PolishRejected(v.reason);
  return { text, records: [run.record] };
}
