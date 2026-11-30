import { makeModel, generate } from './ai/engine';
import { EXTRACT_JSON_SCHEMA, EXTRACT_SCHEMA, EXTRACT_SYSTEM, DOC_WRAP } from './ai/prompts';
import { ExtractionSchemaError, parseExtraction, validateExtraction, type Extracted } from './claims/extract';
import { scoreDoc, summarise, type Doc, type FieldScore } from './claims/score';
import { sha256Text } from './core/canonical';
import { MODEL_CONFIG, SDK_VERSIONS } from './ai/firebase';
import type { ClaimKind } from './claims/types';

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };

export async function runEval(mode: 'only_in_cloud' | 'only_on_device', onProgress: (done: number, total: number) => void = () => {}) {
  const docs: Doc[] = (await (await fetch('/eval/claimback_corpus.json')).json()).docs;
  const started = new Date().toISOString(); const scores: FieldScore[] = []; const calls: { ms?: number }[] = []; let failures = 0, echo = 0, i = 0;
  for (const d of docs) {
    onProgress(++i, docs.length); const t0 = performance.now();
    try {
      const r = await generate(makeModel(mode, EXTRACT_SYSTEM(d.kind as ClaimKind), EXTRACT_SCHEMA, EXTRACT_JSON_SCHEMA), mode, [DOC_WRAP(d.text)], await sha256Text(d.text));
      if (r.text.includes('just echoing back')) { echo++; throw new ExtractionSchemaError('echo stub'); }
      let fields: Extracted[] = [];
      try { fields = validateExtraction(parseExtraction(r.text, d.kind as ClaimKind), { kind: 'text', text: d.text }); } catch { failures++; }
      scores.push(...scoreDoc(d, fields)); calls.push({ ms: Math.round(performance.now() - t0) });
    } catch { failures++; scores.push(...scoreDoc(d, [])); }
  }
  const nonTrap = new Set(docs.filter((x) => !x.id.startsWith('trap_')).map((x) => x.id));
  return { mode, evidence_mode: mode === 'only_in_cloud' ? 'SDK_CLOUD_LIVE' : 'SDK_LOCAL_LIVE', started, ended: new Date().toISOString(), sdk: SDK_VERSIONS, cloud_model: MODEL_CONFIG.cloudModel, docs: docs.length, call_failures: failures, echo_stub_responses: echo, overall: summarise(scores), non_trap: summarise(scores.filter((s) => nonTrap.has(s.doc))), median_ms: median(calls.map((c) => c.ms!).filter(Boolean)), wrong_fields: scores.filter((s) => s.outcome === 'wrong' || s.outcome === 'hallucinated'), missing_fields: scores.filter((s) => s.outcome === 'missing').length, ua: navigator.userAgent };
}
