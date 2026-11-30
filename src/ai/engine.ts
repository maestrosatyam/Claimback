import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, InferenceSource, type GenerativeModel } from 'firebase/ai';
import type { InferenceRecord, Provenance, RequestedMode } from '../core/types';
import { getFirebase, MODEL_CONFIG, SDK_VERSIONS } from './firebase';

export class NotConfiguredError extends Error {}
export class SourceViolationError extends Error {}

export const MODE_CONST: Record<RequestedMode, (typeof InferenceMode)[keyof typeof InferenceMode]> = {
  only_on_device: InferenceMode.ONLY_ON_DEVICE,
  prefer_on_device: InferenceMode.PREFER_ON_DEVICE,
  only_in_cloud: InferenceMode.ONLY_IN_CLOUD,
};

export function makeModel(mode: RequestedMode, systemInstruction: string, responseSchema: unknown, jsonSchema?: object): GenerativeModel {
  const fb = getFirebase();
  if (!fb.ready) throw new NotConfiguredError(fb.reason);
  const ai = getAI(fb.app, { backend: new GoogleAIBackend() });
  return getGenerativeModel(ai, {
    mode: MODE_CONST[mode],
    inCloudParams: { model: MODEL_CONFIG.cloudModel, systemInstruction, generationConfig: { responseMimeType: 'application/json', responseSchema: responseSchema as never, temperature: 0 } },
    // The SDK's on-device adapter does NOT read systemInstruction/responseSchema (verified in @firebase/ai 3.1.0 ChromeAdapterImpl):
    // pass them through Chrome's own options so the local model sees the rules and is constrained to the JSON schema.
    onDeviceParams: { createOptions: { initialPrompts: [{ role: 'system', content: systemInstruction }] }, promptOptions: jsonSchema ? { responseConstraint: jsonSchema } : {} },
  } as never);
}

export type Part = string | { inlineData: { mimeType: string; data: string } };

export interface LiveRun { text: string; record: InferenceRecord }

export function b64(bytes: Uint8Array): string {
  let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Calls the SDK and records requested mode vs the SDK-reported source. Missing metadata stays unknown. */
export async function generate(model: GenerativeModel, mode: RequestedMode, parts: Part[], inputSha256: string, signal?: AbortSignal): Promise<LiveRun> {
  const started = new Date();
  const runId = 'run_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const content = parts.map((p) => (typeof p === 'string' ? { text: p } : p));
  const res = await model.generateContent({ contents: [{ role: 'user', parts: content }] } as never, signal ? { signal } as never : undefined);
  const src = (res.response as { inferenceSource?: string }).inferenceSource;
  const observed = src === InferenceSource.ON_DEVICE ? 'on_device' : src === InferenceSource.IN_CLOUD ? 'in_cloud' : 'unknown';
  if (mode === 'only_on_device' && observed === 'in_cloud') throw new SourceViolationError('local-only request was served from the cloud; result discarded');
  if (mode === 'only_in_cloud' && observed === 'on_device') throw new SourceViolationError('cloud request reported on-device source');
  if (import.meta.env.DEV) console.debug('[claimback dev] source=%s raw=%s', observed, res.response.text().slice(0, 600));
  const provenance: Provenance = observed === 'on_device' ? 'SDK_LOCAL_LIVE' : observed === 'in_cloud' ? 'SDK_CLOUD_LIVE' : 'SDK_LIVE_SOURCE_UNKNOWN';
  const um = (res.response as { usageMetadata?: unknown; modelVersion?: string });
  return {
    text: res.response.text(),
    record: {
      run_id: runId, input_sha256: inputSha256, requested_mode: mode, observed_source: observed, provenance,
      status: observed === 'unknown' ? 'unknown' : 'succeeded', sdk_version: SDK_VERSIONS.firebase,
      model_version: um.modelVersion ?? null, started_at: started.toISOString(), ended_at: new Date().toISOString(),
    },
  };
}

/** Real Chrome Prompt API readiness, used only for display; actual routing still goes through the SDK. */
export type Capability = 'unknown' | 'unavailable' | 'downloadable' | 'downloading' | 'available';
export async function localCapability(withImage = false): Promise<Capability> {
  const LM = (globalThis as unknown as { LanguageModel?: { availability(o?: unknown): Promise<string> } }).LanguageModel;
  if (!LM) return 'unavailable';
  try {
    const a = await LM.availability({ expectedInputs: withImage ? [{ type: 'text', languages: ['en'] }, { type: 'image' }] : [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] });
    return (['unavailable', 'downloadable', 'downloading', 'available'].includes(a) ? a : 'unknown') as Capability;
  } catch { return 'unknown'; }
}
