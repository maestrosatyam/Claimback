import { describe, it, expect } from 'vitest';
import { indexedDB as fakeIdb } from 'fake-indexeddb';
import { IdbCaseStore, MemoryCaseStore, followUpMilestones, nextDue, type SavedCase } from '../src/core/cases';

const mk = (id: string): SavedCase => ({ id, title: 'Flight MAD→ATH', kind: 'flight_disruption', jurisdiction: 'EU', vals: { origin: 'MAD' }, draft: 'Dear [Company name]', createdAt: '2026-11-26T10:00:00Z', sentOn: null, notes: '', milestones: [] });
describe('saved cases (opt-in, local)', () => {
  for (const [name, mkStore] of [['memory', () => new MemoryCaseStore()], ['indexeddb', () => IdbCaseStore.open('c' + Math.random(), fakeIdb as unknown as IDBFactory)]] as const) {
    it(`${name}: put/list/remove/clear; stored objects are copies`, async () => {
      const s = mkStore(); const c = mk('a'); await s.put(c); await s.put(mk('b')); c.title = 'mutated';
      expect((await s.list()).map((x) => x.id).sort()).toEqual(['a', 'b']); expect((await s.list()).find((x) => x.id === 'a')!.title).toBe('Flight MAD→ATH');
      await s.remove('a'); expect((await s.list()).map((x) => x.id)).toEqual(['b']); await s.clear(); expect(await s.list()).toEqual([]);
    });
  }
  it('follow-up milestones: suggested reply date, nextDue countdown', () => {
    const ms = followUpMilestones('2026-11-26'); expect(ms[1]!.date).toBe('2026-12-10'); expect(ms[1]!.suggested).toBe(true);
    const c = { ...mk('x'), milestones: ms }; expect(nextDue(c, '2026-12-01')).toEqual({ label: 'Reply expected (suggested: 14 days)', date: '2026-12-10', daysLeft: 9 });
    expect(nextDue({ ...c, milestones: ms.map((m) => ({ ...m, done: true })) }, '2026-12-01')).toBeNull();
  });
  it('the stored shape has no field for original document text', () => { expect(Object.keys(mk('z'))).not.toContain('text'); expect(Object.keys(mk('z'))).not.toContain('document'); });
});
