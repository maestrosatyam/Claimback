import type { Extracted } from './extract';

export interface Doc { id: string; kind: string; text: string; gold: Record<string, string | null> }
export type Outcome = 'correct' | 'wrong' | 'hallucinated' | 'missing' | 'correctly_empty';
export interface FieldScore { doc: string; field: string; outcome: Outcome; got: string | null; gold: string | null; status?: Extracted['status'] }

const same = (name: string, a: string, b: string) => (name === 'amount' ? Number(a) === Number(b) : a.toLowerCase() === b.toLowerCase());

/** Compare extraction output to gold. A field the gold says is absent (null) must not appear as a valid value. */
export function scoreDoc(doc: Doc, got: Extracted[]): FieldScore[] {
  const out: FieldScore[] = [];
  for (const [field, gold] of Object.entries(doc.gold)) {
    const g = got.find((x) => x.name === field && x.status !== 'invalid');
    const rec = { doc: doc.id, field, got: g?.value ?? null, gold, status: g?.status };
    if (gold === null) out.push({ ...rec, outcome: g ? 'hallucinated' : 'correctly_empty' });
    else if (!g) out.push({ ...rec, outcome: 'missing' });
    else out.push({ ...rec, outcome: same(field, g.value, gold) ? 'correct' : 'wrong' });
  }
  return out;
}

export function summarise(scores: FieldScore[]) {
  const n = (o: Outcome) => scores.filter((s) => s.outcome === o).length;
  const present = scores.filter((s) => s.gold !== null);
  const verifiedWrong = scores.filter((s) => (s.outcome === 'wrong' || s.outcome === 'hallucinated') && s.status === 'verified_in_text').length;
  return {
    fields: scores.length, correct: n('correct'), wrong: n('wrong'), hallucinated: n('hallucinated'), missing: n('missing'), correctly_empty: n('correctly_empty'),
    recall_of_present_fields: present.length ? Math.round((n('correct') / present.length) * 1000) / 1000 : null,
    precision_of_returned_values: n('correct') + n('wrong') + n('hallucinated') ? Math.round((n('correct') / (n('correct') + n('wrong') + n('hallucinated'))) * 1000) / 1000 : null,
    wrong_or_hallucinated_but_marked_verified_in_text: verifiedWrong,
  };
}
