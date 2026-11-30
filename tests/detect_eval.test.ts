import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { detectKinds } from '../src/claims/detect';

describe('kind detection accuracy on the synthetic corpus (deterministic, no AI)', () => {
  it('measures top-1 accuracy and writes the result file', () => {
    const docs: { id: string; kind: string; text: string }[] = JSON.parse(readFileSync('evaluation/claimback_corpus.json', 'utf8')).docs.filter((d: { id: string }) => !d.id.startsWith('trap_'));
    const rows = docs.map((d) => ({ id: d.id, gold: d.kind, got: detectKinds(d.text)[0]?.kind ?? null }));
    const ok = rows.filter((r) => r.gold === r.got).length;
    const byKind: Record<string, { n: number; ok: number }> = {};
    for (const r of rows) { (byKind[r.gold] ??= { n: 0, ok: 0 }).n++; if (r.got === r.gold) byKind[r.gold]!.ok++; }
    writeFileSync('evaluation/detection_results.json', JSON.stringify({ method: 'keyword_scoring_v1', evidence_mode: 'SYNTHETIC_FIXTURE', ai_used: false, docs: rows.length, top1_correct: ok, accuracy: Math.round((ok / rows.length) * 1000) / 1000, by_kind: byKind, wrong: rows.filter((r) => r.gold !== r.got) }, null, 1));
    expect(rows.length).toBeGreaterThan(60);
  });
});
