import { describe, it, expect } from 'vitest';
import { assessOrder, assessFaulty, assessWithdrawal, assessCharge } from '../src/claims/consumer';
import { addMonths, nextWeekday, parseDay, fmt } from '../src/claims/dates';

describe('dates', () => {
  it('parse/validate, month-end, weekend shift', () => {
    expect(parseDay('2026-02-30')).toBeNull(); expect(parseDay('26-1-1')).toBeNull();
    expect(fmt(addMonths(parseDay('2026-08-31')!, 6))).toBe('2027-02-28');
    expect(fmt(nextWeekday(parseDay('2026-11-28')!))).toBe('2026-11-30'); // Saturday -> Monday
  });
});
describe('order not delivered', () => {
  const b = { jurisdiction: 'UK' as const, orderDate: '2026-10-01', promisedDate: null, today: '2026-11-10', delivered: false, timeWasEssential: false };
  it('UK default 30 days: late after 31 Oct', () => { const r = assessOrder(b); expect(r.state).toBe('may_qualify'); expect(r.facts[1]!.value).toBe('2026-10-31'); });
  it('within the delivery window', () => { expect(assessOrder({ ...b, today: '2026-10-31' }).state).toBe('does_not_appear_to_qualify'); });
  it('US credit application 50 days; deemed cancel 30 days after original deadline', () => {
    const r = assessOrder({ ...b, jurisdiction: 'US', paidByCreditApplication: true, today: '2026-12-15' });
    expect(r.facts[1]!.value).toBe('2026-11-20'); expect(r.deadlines[0]!.date).toBe('2026-12-20');
  });
  it('invalid date asks for fix; delivered is not a claim', () => { expect(assessOrder({ ...b, orderDate: 'x' }).missing.length).toBe(1); expect(assessOrder({ ...b, delivered: true }).state).toBe('does_not_appear_to_qualify'); });
});
describe('faulty goods', () => {
  const b = { jurisdiction: 'UK' as const, deliveryDate: '2026-06-01', defectNoticedDate: '2026-06-20', today: '2026-11-26', boughtFromBusiness: true, secondHand: false, repairOrReplaceAlreadyFailed: false };
  it('UK within 30 days -> reject', () => { const r = assessFaulty(b); expect(r.state).toBe('may_qualify'); expect(r.reasons[0]!.text).toMatch(/reject/); });
  it('UK within 6 months -> presumption', () => { expect(assessFaulty({ ...b, defectNoticedDate: '2026-09-01' }).reasons[0]!.text).toMatch(/presumed/); });
  it('EU within 1y vs after 2y', () => { expect(assessFaulty({ ...b, jurisdiction: 'EU', defectNoticedDate: '2027-01-01' }).state).toBe('may_qualify'); expect(assessFaulty({ ...b, jurisdiction: 'EU', defectNoticedDate: '2028-06-02' }).state).toBe('does_not_appear_to_qualify'); });
  it('US is outside scope and says so honestly; private seller excluded', () => { expect(assessFaulty({ ...b, jurisdiction: 'US' }).state).toBe('outside_scope'); expect(assessFaulty({ ...b, boughtFromBusiness: false }).state).toBe('does_not_appear_to_qualify'); });
});
describe('withdrawal', () => {
  const b = { jurisdiction: 'EU' as const, kind: 'goods' as const, contractOrDeliveryDate: '2026-11-14', today: '2026-11-26', excludedItem: false, boughtOnlineOrRemotely: true, boughtFromBusiness: true };
  it('EU: 14th day Saturday 28 Nov moves to Monday 30 Nov', () => { const r = assessWithdrawal(b); expect(r.state).toBe('may_qualify'); expect(r.deadlines[0]!.date).toBe('2026-11-30'); });
  it('UK: no weekend shift; expired', () => { const r = assessWithdrawal({ ...b, jurisdiction: 'UK', today: '2026-12-02' }); expect(r.deadlines[0]!.date).toBe('2026-11-28'); expect(r.state).toBe('does_not_appear_to_qualify'); });
  it('unknown exclusions => more info; shop purchase => no', () => { expect(assessWithdrawal({ ...b, excludedItem: null }).state).toBe('needs_more_information'); expect(assessWithdrawal({ ...b, boughtOnlineOrRemotely: false }).state).toBe('does_not_appear_to_qualify'); });
});
describe('charges', () => {
  const b = { jurisdiction: 'US' as const, paidWith: 'credit_card' as const, statementDateFirstShowingCharge: '2026-10-15', today: '2026-11-26', reason: 'not_mine' as const };
  it('US credit card: 60 day window', () => { const r = assessCharge(b); expect(r.state).toBe('may_qualify'); expect(r.deadlines[0]!.date).toBe('2026-12-14'); expect(assessCharge({ ...b, today: '2026-12-15' }).state).toBe('does_not_appear_to_qualify'); });
  it('debit card is outside the verified rules (no invented protections)', () => { expect(assessCharge({ ...b, paidWith: 'debit_card' }).state).toBe('outside_scope'); });
  it('UK s75 price band', () => { const u = { ...b, jurisdiction: 'UK' as const, reason: 'not_delivered' as const, singleItemPrice: 100 }; expect(assessCharge(u).state).toBe('does_not_appear_to_qualify'); expect(assessCharge({ ...u, singleItemPrice: 100.01 }).state).toBe('may_qualify'); });
});
describe('no overclaiming', () => {
  it('no assessment text promises an outcome', () => {
    const outs = [assessOrder({ jurisdiction: 'EU', orderDate: '2026-09-01', promisedDate: null, today: '2026-11-26', delivered: false, timeWasEssential: true }), assessFaulty({ jurisdiction: 'EU', deliveryDate: '2026-06-01', defectNoticedDate: '2026-07-01', today: '2026-11-26', boughtFromBusiness: true, secondHand: false, repairOrReplaceAlreadyFailed: true })];
    for (const o of outs) expect(JSON.stringify(o)).not.toMatch(/you will (win|get|receive)|guaranteed|entitled to a full refund/i);
  });
});
