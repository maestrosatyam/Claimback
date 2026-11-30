// PRIVATE LOCAL-ONLY PATH. This module must only ever request the on-device mode; tests assert it.
import type { InferenceRecord } from '../core/types';
import { LIMITS } from '../core/types';
import { sha256Bytes, sha256Text } from '../core/canonical';
import type { ClaimKind } from '../claims/types';
import { ExtractionSchemaError, parseExtraction, validateExtraction, type Extracted } from '../claims/extract';
import { b64, generate, makeModel } from './engine';
import { DOC_WRAP, EXTRACT_JSON_SCHEMA, EXTRACT_SCHEMA, EXTRACT_SYSTEM, IMAGE_PROMPT, REPAIR } from './prompts';

const MODE = 'only_on_device' as const;
export interface Outcome { fields: Extracted[]; records: InferenceRecord[]; repaired: boolean }

/** Must be called from a user gesture. Downloads the on-device model if needed. */
export async function prepareDevice(kind: ClaimKind, onProgress: (p: number) => void): Promise<void> {
  await makeModel(MODE, EXTRACT_SYSTEM(kind), EXTRACT_SCHEMA, EXTRACT_JSON_SCHEMA).initializeDeviceModel(onProgress);
}

export async function extractLocalText(kind: ClaimKind, text: string, signal?: AbortSignal): Promise<Outcome> {
  if (Array.from(text).length > LIMITS.maxTextCodePoints) throw new Error(`The document is longer than ${LIMITS.maxTextCodePoints} characters, which is more than the on-device model can take.`);
  const model = makeModel(MODE, EXTRACT_SYSTEM(kind), EXTRACT_SCHEMA, EXTRACT_JSON_SCHEMA);
  const sha = await sha256Text(text); const records: InferenceRecord[] = [];
  for (let i = 0; i <= LIMITS.maxSchemaRepairs; i++) {
    const run = await generate(model, MODE, [DOC_WRAP(text) + (i ? REPAIR : '')], sha, signal);
    records.push(run.record);
    try { return { fields: validateExtraction(parseExtraction(run.text, kind), { kind: 'text', text }), records, repaired: i > 0 }; }
    catch (e) { if (!(e instanceof ExtractionSchemaError) || i === LIMITS.maxSchemaRepairs) throw e; }
  }
  throw new ExtractionSchemaError('unreachable');
}

export async function extractLocalImage(kind: ClaimKind, bytes: Uint8Array, mime: 'image/png' | 'image/jpeg', signal?: AbortSignal): Promise<Outcome> {
  const model = makeModel(MODE, EXTRACT_SYSTEM(kind), EXTRACT_SCHEMA, EXTRACT_JSON_SCHEMA);
  const sha = await sha256Bytes(bytes); const records: InferenceRecord[] = [];
  for (let i = 0; i <= LIMITS.maxSchemaRepairs; i++) {
    const run = await generate(model, MODE, [IMAGE_PROMPT + (i ? REPAIR : ''), { inlineData: { mimeType: mime, data: b64(bytes) } }], sha, signal);
    records.push(run.record);
    try { return { fields: validateExtraction(parseExtraction(run.text, kind), { kind: 'image' }), records, repaired: i > 0 }; }
    catch (e) { if (!(e instanceof ExtractionSchemaError) || i === LIMITS.maxSchemaRepairs) throw e; }
  }
  throw new ExtractionSchemaError('unreachable');
}
