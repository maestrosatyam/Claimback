import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { regexExtract } from '../src/claims/regex';
import { scoreDoc, summarise, type Doc, type FieldScore } from '../src/claims/score';

describe('regex baseline on the 77-doc synthetic corpus (SYNTHETIC_FIXTURE, no AI)', () => {
  const docs: Doc[] = JSON.parse(readFileSync('evaluation/claimback_corpus.json', 'utf8')).docs;
  it('scores and records results', () => {
    const scores: FieldScore[] = docs.flatMap((d) => scoreDoc(d, regexExtract(d.kind, d.text)));
    const by = (f: (d: Doc) => boolean) => summarise(scores.filter((s) => f(docs.find((d) => d.id === s.doc)!)));
    const result = { method: 'regex_baseline_v1', evidence_mode: 'SYNTHETIC_FIXTURE', ai_used: false, docs: docs.length, overall: summarise(scores), traps_only: by((d) => d.id.startsWith('trap_')), non_trap: by((d) => !d.id.startsWith('trap_')) };
    writeFileSync('evaluation/baseline_results.json', JSON.stringify(result, null, 1));
    expect(docs).toHaveLength(77); expect(result.overall.fields).toBeGreaterThan(100);
  });
});
