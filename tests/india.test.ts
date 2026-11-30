import { describe, it, expect } from 'vitest';
import { assessBankIN, assessFlightIN, assessForum, assessRailIN, assessOrderIN, assessFaultyIN, filingFee, forumFor } from '../src/claims/india';
import { compute } from '../src/ui/forms';
import { SOURCES } from '../src/claims/sources';
import { detectKinds, suggestJurisdiction } from '../src/claims/detect';
import { forumMilestones } from '../src/core/cases';

const L = 100_000, CR = 10_000_000;
describe('India: commission and fee tables (checked against the Gazette text listed in docs/SOURCES.md)', () => {
  it('pecuniary jurisdiction by consideration paid', () => { expect(forumFor(50 * L)).toBe('District'); expect(forumFor(50 * L + 1)).toBe('State'); expect(forumFor(2 * CR)).toBe('State'); expect(forumFor(2 * CR + 1)).toBe('National'); });
  it('fee bands incl. edges', () => {
    const t: [number, number][] = [[1, 0], [5 * L, 0], [5 * L + 1, 200], [10 * L, 200], [10 * L + 1, 400], [20 * L, 400], [50 * L, 1000], [50 * L + 1, 2000], [1 * CR, 2000], [2 * CR, 2500], [4 * CR, 3000], [6 * CR, 4000], [8 * CR, 5000], [10 * CR, 6000], [10 * CR + 1, 7500]];
    for (const [c, f] of t) expect(filingFee(c), String(c)).toBe(f);
  });
});
describe('consumer forum assessment', () => {
  const f = { consideration: 45000, causeDate: '2026-10-20', today: '2026-11-26', issue: 'defect' as const, triedSeller: true, commercialPurpose: false };
  it('district commission, nil fee, limitation 2 years, price paid as firm estimate, no promise', () => {
    const a = assessForum(f); expect(a.state).toBe('may_qualify'); expect(a.facts.map((x) => x.value)).toEqual(['₹45,000', 'District Commission', 'Nil']); expect(a.deadlines[0]!.date).toBe('2028-10-20'); expect(a.estimate).toMatchObject({ amount: 45000, currency: 'INR' }); expect(JSON.stringify(a)).not.toMatch(/you will (win|get)/i);
    expect(a.reasons.some((r) => r.ruleId === 'IN_LEGAL_NOTICE_NOT_MANDATORY')).toBe(true);
  });
  it('late complaint and commercial purpose and missing facts', () => {
    expect(assessForum({ ...f, causeDate: '2024-01-01' }).state).toBe('does_not_appear_to_qualify'); expect(assessForum({ ...f, commercialPurpose: true }).state).toBe('does_not_appear_to_qualify'); expect(assessForum({ ...f, consideration: null }).state).toBe('needs_more_information');
    expect(assessForum({ ...f, consideration: 6_000_000 }).facts[1]!.value).toBe('State Commission');
  });
  it('follow-up milestones after filing', () => { const m = forumMilestones('2026-11-26'); expect(m[1]!.date).toBe('2026-12-17'); expect(m.every((x) => x.suggested || x.done)).toBe(true); });
});
describe('DGCA CAR Part IV', () => {
  const db = { disruption: 'denied_boarding' as const, fareWithFuel: 5200, noticeDays: null, blockTime: '' as const, alternateWithin24h: true, alternateAccepted: null, alternateWithin1h: false, delayMinutes: null, extraordinaryCited: 'unknown' as const };
  it('denied boarding: 200% cap 10,000 within 24h; 400% cap 20,000 later; none if alternate within 1h', () => {
    expect(assessFlightIN(db).estimate?.amount).toBe(10000); expect(assessFlightIN({ ...db, fareWithFuel: 3000 }).estimate?.amount).toBe(6000);
    expect(assessFlightIN({ ...db, alternateWithin24h: false }).estimate?.amount).toBe(20000); expect(assessFlightIN({ ...db, fareWithFuel: 3000, alternateWithin24h: false }).estimate?.amount).toBe(12000); expect(assessFlightIN({ ...db, alternateWithin1h: true }).state).toBe('does_not_appear_to_qualify');
  });
  it('cancellation: block-time amounts capped by fare; none with 14+ days notice or accepted alternate', () => {
    const c = { ...db, disruption: 'cancellation' as const, noticeDays: 5, blockTime: '1to2' as const, alternateAccepted: false };
    expect(assessFlightIN(c).estimate?.amount).toBe(5200); expect(assessFlightIN({ ...c, fareWithFuel: 9000 }).estimate?.amount).toBe(7500); expect(assessFlightIN({ ...c, blockTime: 'over2', fareWithFuel: 12000 }).estimate?.amount).toBe(10000); expect(assessFlightIN({ ...c, blockTime: 'upto1', fareWithFuel: 12000 }).estimate?.amount).toBe(5000);
    expect(assessFlightIN({ ...c, noticeDays: 14 }).state).toBe('does_not_appear_to_qualify'); expect(assessFlightIN({ ...c, alternateAccepted: true }).state).toBe('does_not_appear_to_qualify');
  });
  it('delay: care only, no cash; >6h gives refund option', () => { const d = assessFlightIN({ ...db, disruption: 'delay', delayMinutes: 400 }); expect(d.state).toBe('may_qualify'); expect(d.estimate).toBeNull(); expect(assessFlightIN({ ...db, disruption: 'delay', delayMinutes: 200 }).state).toBe('does_not_appear_to_qualify'); });
});
describe('RBI rules', () => {
  const u = { problem: 'unauthorised' as const, workingDaysToReport: 2, accountType: '' as const, sharedCredentials: false, txnType: '' as const, txnDate: '', resolvedDate: '', today: '2026-11-26' };
  it('zero liability within 3 working days; caps 5,000 / 10,000 / 25,000 for 4–7 days; policy after 7', () => {
    expect(assessBankIN(u).state).toBe('may_qualify'); expect(assessBankIN(u).estimate).toMatchObject({ kind: 'max_liability', amount: 0 });
    expect(assessBankIN({ ...u, workingDaysToReport: 5, accountType: 'bsbd' }).estimate).toMatchObject({ kind: 'max_liability', amount: 5000 }); expect(assessBankIN({ ...u, workingDaysToReport: 7, accountType: 'other_savings' }).estimate?.amount).toBe(10000); expect(assessBankIN({ ...u, workingDaysToReport: 4, accountType: 'current_large' }).estimate?.amount).toBe(25000);
    expect(assessBankIN({ ...u, workingDaysToReport: 9 }).state).toBe('depends_on_policy'); expect(assessBankIN({ ...u, workingDaysToReport: 5 }).state).toBe('needs_more_information');
  });
  it('shared credentials is flagged, not decided', () => { expect(assessBankIN({ ...u, sharedCredentials: true }).reasons.some((r) => /shared your credentials/.test(r.text))).toBe(true); });
  it('failed transaction: T+1 for UPI/IMPS, T+5 for merchant/ATM/PoS, ₹100 per day', () => {
    const f = { ...u, problem: 'failed' as const, txnType: 'upi_transfer' as const, txnDate: '2026-11-20' };
    expect(assessBankIN(f).estimate?.amount).toBe(500); expect(assessBankIN({ ...f, txnType: 'upi_merchant' }).estimate?.amount).toBe(100); expect(assessBankIN({ ...f, txnType: 'atm', txnDate: '2026-11-22' }).state).toBe('does_not_appear_to_qualify');
    expect(assessBankIN({ ...f, resolvedDate: '2026-11-23' }).estimate?.amount).toBe(200);
  });
});
describe('rail, orders, faulty (India)', () => {
  it('rail: refund only if >3h late and TDR before departure', () => { expect(assessRailIN({ delayMinutes: 200, price: 1500, tdrBeforeDeparture: true }).estimate?.amount).toBe(1500); expect(assessRailIN({ delayMinutes: 200, price: 1500, tdrBeforeDeparture: false }).state).toBe('does_not_appear_to_qualify'); expect(assessRailIN({ delayMinutes: 150, price: 1500, tdrBeforeDeparture: true }).state).toBe('does_not_appear_to_qualify'); });
  it('order needs a promised date (no default period in India); cites the 48h/1-month grievance rule', () => {
    expect(assessOrderIN({ orderDate: '2026-10-01', promisedDate: null, today: '2026-11-26', delivered: false }).state).toBe('needs_more_information');
    const a = assessOrderIN({ orderDate: '2026-10-01', promisedDate: '2026-10-08', today: '2026-11-26', delivered: false }); expect(a.state).toBe('may_qualify'); expect(a.reasons.some((r) => r.ruleId === 'IN_ECOM_GRIEVANCE_48H_1M')).toBe(true);
    expect(assessFaultyIN({ deliveryDate: '2026-08-03', noticedDate: '2026-10-20', today: '2026-11-26', business: true }).deadlines[0]!.date).toBe('2028-10-20');
  });
  it('compute wiring + sources + detection', () => {
    expect(compute('flight_disruption', 'IN', { jurisdiction: 'IN', disruption: 'denied_boarding', fare: '5200', alt1h: 'no', alt24h: 'yes' }, '2026-11-26').estimate?.amount).toBe(10000);
    expect(compute('consumer_forum', 'IN', { jurisdiction: 'IN', consideration: '45000', causeDate: '2026-10-20', issue: 'defect' }, '2026-11-26').facts[1]!.value).toBe('District Commission');
    expect(compute('baggage_problem', 'IN', { jurisdiction: 'IN' }, '2026-11-26').state).toBe('outside_scope');
    for (const a of [assessForum({ consideration: 1, causeDate: '2026-11-01', today: '2026-11-26', issue: 'defect', triedSeller: null, commercialPurpose: false }), assessFlightIN({ disruption: 'delay', fareWithFuel: 1, noticeDays: null, blockTime: '', alternateWithin24h: null, alternateAccepted: null, alternateWithin1h: null, delayMinutes: 500, extraordinaryCited: 'unknown' }), assessBankIN({ problem: 'failed', workingDaysToReport: null, accountType: '', sharedCredentials: null, txnType: 'imps', txnDate: '2026-11-01', resolvedDate: '', today: '2026-11-26' }), assessRailIN({ delayMinutes: 200, price: 1, tdrBeforeDeparture: true }), assessOrderIN({ orderDate: '2026-10-01', promisedDate: '2026-10-08', today: '2026-11-26', delivered: false })]) for (const r of a.reasons) expect(SOURCES[r.ruleId], r.ruleId).toBeTruthy();
    expect(suggestJurisdiction('Paid ₹5,000 via UPI').jurisdiction).toBe('IN'); expect(suggestJurisdiction('Flight DEL to BOM').jurisdiction).toBe('IN'); expect(detectKinds('I want to file a consumer forum complaint at the District Commission')[0]!.kind).toBe('consumer_forum');
  });
});
