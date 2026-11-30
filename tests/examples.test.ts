import { describe, it, expect } from 'vitest';
import { makeExamples } from '../src/ui/examples';
import { analyse, compute } from '../src/ui/forms';

const today = new Date().toISOString().slice(0, 10);
describe('every example button gives a useful first result (no AI involved)', () => {
  for (const ex of makeExamples()) {
    it(ex.label, () => {
      const an = analyse(ex.text, 'en-GB');
      expect(an.kind, 'kind detected').not.toBeNull(); expect(an.jur, 'region suggested').not.toBeNull();
      const a = compute(an.kind!, an.jur!, { ...an.vals, jurisdiction: an.jur! }, today);
      // Never an empty headline: there is an amount, a reason the user can read, a deadline, or an explicit question.
      expect(a.estimate !== null || a.reasons.length > 0 || a.missing.length > 0 || a.deadlines.length > 0).toBe(true);
      if (a.state === 'may_qualify') expect(a.reasons.length + a.deadlines.length + (a.estimate ? 1 : 0)).toBeGreaterThan(0);
    });
  }
  it('the flagship examples answer without any questions', () => {
    for (const label of ['Delayed flight', 'Bumped from a US flight', 'Delayed train', 'Parcel never came', 'India: bumped from a flight', 'India: UPI payment failed', 'India: consumer complaint']) {
      const ex = makeExamples().find((e) => e.label === label)!; const an = analyse(ex.text);
      const a = compute(an.kind!, an.jur!, { ...an.vals, jurisdiction: an.jur! }, today);
      expect(a.state, label).toBe('may_qualify'); expect(a.missing, label).toEqual([]);
    }
  });
});
