// "Bring your own model" path: on by default; build with VITE_ENABLE_BYO=false to remove it.
// NOT Firebase AI Logic: it talks directly to an endpoint the user chooses (their own Gemini key, or any OpenAI-compatible
// server such as Ollama / LM Studio / vLLM / a hosted gateway). It receives only content the user approved in the same
// consent sheet, and the same validators run on its output. The key stays in this browser.
import type { ApprovedPayload, InferenceRecord } from '../core/types';
import { payloadDigest } from '../core/canonical';
import type { ClaimKind } from '../claims/types';
import { ExtractionSchemaError, parseExtraction, validateExtraction, type Extracted } from '../claims/extract';
import { validatePolish } from '../claims/draft';
import { DOC_WRAP, EXTRACT_SYSTEM, POLISH_SYSTEM } from './prompts';
import { PolishRejected } from './approved';

export const BYO_ENABLED = import.meta.env.VITE_ENABLE_BYO !== 'false';
export interface ByoConfig { provider: 'openai_compat' | 'gemini_key'; endpoint: string; model: string; key: string }
export const BYO_PRESETS: { label: string; cfg: Omit<ByoConfig, 'key'> }[] = [
  { label: 'Ollama on this computer', cfg: { provider: 'openai_compat', endpoint: 'http://localhost:11434/v1', model: 'llama3.2' } },
  { label: 'LM Studio on this computer', cfg: { provider: 'openai_compat', endpoint: 'http://localhost:1234/v1', model: 'local-model' } },
  { label: 'My own Gemini API key', cfg: { provider: 'gemini_key', endpoint: 'https://generativelanguage.googleapis.com', model: 'gemini-flash-lite-latest' } },
  { label: 'Any OpenAI-compatible endpoint', cfg: { provider: 'openai_compat', endpoint: 'https://', model: '' } },
];
const KEY = 'claimback-byo';
export const loadByo = (remembered = true): ByoConfig | null => { try { const v = JSON.parse((remembered ? localStorage : sessionStorage).getItem(KEY) ?? 'null'); return v && v.endpoint ? v : null; } catch { return null; } };
export const saveByo = (c: ByoConfig, remember: boolean) => { try { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); (remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(c)); } catch { /* ignore */ } };
export const clearByo = () => { try { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); } catch { /* ignore */ } };

async function chat(cfg: ByoConfig, system: string, user: string, signal?: AbortSignal): Promise<string> {
  const base = cfg.endpoint.replace(/\/+$/, '');
  if (cfg.provider === 'gemini_key') {
    const r = await fetch(`${base}/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.key }, body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } }) });
    if (!r.ok) throw new Error(`Your Gemini key/endpoint answered ${r.status}`);
    const j = await r.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] }; return j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  }
  const r = await fetch(`${base}/chat/completions`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', ...(cfg.key ? { Authorization: `Bearer ${cfg.key}` } : {}) }, body: JSON.stringify({ model: cfg.model, temperature: 0, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }) });
  if (!r.ok) throw new Error(`Your endpoint answered ${r.status}`);
  const j = await r.json() as { choices?: { message?: { content?: string } }[] }; return j.choices?.[0]?.message?.content ?? '';
}
const record = async (p: ApprovedPayload, t0: Date): Promise<InferenceRecord> => ({ run_id: 'run_byo_' + crypto.randomUUID().replace(/-/g, '').slice(0, 10), input_sha256: await payloadDigest(p), requested_mode: 'only_in_cloud', observed_source: 'unknown', provenance: 'SDK_LIVE_SOURCE_UNKNOWN', status: 'unknown', sdk_version: null, model_version: null, started_at: t0.toISOString(), ended_at: new Date().toISOString() });

export async function extractByo(cfg: ByoConfig, p: ApprovedPayload, signal?: AbortSignal): Promise<{ fields: Extracted[]; records: InferenceRecord[] }> {
  if (p.scope !== 'approved_source' || p.approved_image || !p.approved_text) throw new Error('Your own model reads text only. Paste the text instead of an image.');
  const t0 = new Date(); const kind = p.claim_kind as ClaimKind;
  const text = await chat(cfg, EXTRACT_SYSTEM(kind), DOC_WRAP(p.approved_text), signal);
  try { return { fields: validateExtraction(parseExtraction(text, kind), { kind: 'text', text: p.approved_text }), records: [await record(p, t0)] }; } catch (e) { throw e instanceof ExtractionSchemaError ? e : new ExtractionSchemaError('unusable answer'); }
}
export async function polishByo(cfg: ByoConfig, p: ApprovedPayload, signal?: AbortSignal): Promise<{ text: string; records: InferenceRecord[] }> {
  if (p.scope !== 'approved_draft' || !p.approved_text) throw new Error('wrong scope');
  const t0 = new Date(); const raw = await chat(cfg, POLISH_SYSTEM, `Tone: ${p.tone}\n\nMessage (data):\n${p.approved_text}`, signal);
  let text: unknown; try { text = (JSON.parse(raw) as { text?: unknown }).text; } catch { throw new PolishRejected('was not valid JSON'); }
  if (typeof text !== 'string') throw new PolishRejected('had no text');
  const v = validatePolish(p.approved_text, text); if (!v.ok) throw new PolishRejected(v.reason);
  return { text, records: [await record(p, t0)] };
}
