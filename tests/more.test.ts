import { describe, it, expect } from 'vitest';
import { assessPackage, assessSubscription, type PackageFacts, type SubFacts } from '../src/claims/more';
import { assessFaulty } from '../src/claims/consumer';
import { detectKinds } from '../src/claims/detect';
import { SOURCES } from '../src/claims/sources';

const pk: PackageFacts = { jurisdiction: 'UK', who: 'organiser', eventDate: '2026-11-01', today: '2026-11-26', unavoidableAtDestination: null, refundReceived: false, amountPaid: 1800 };
describe('package holidays', () => {
  it('organiser cancelled: refund due 14 days after; overdue noted; estimate is the refund only', () => {
    const r = assessPackage(pk); expect(r.state).toBe('may_qualify'); expect(r.deadlines[0]!.date).toBe('2026-11-15'); expect(r.reasons[0]!.text).toMatch(/overdue/); expect(r.estimate).toMatchObject({ amount: 1800, currency: 'GBP' });
    expect(assessPackage({ ...pk, refundReceived: true }).state).toBe('does_not_appear_to_qualify');
  });
  it('I cancelled: free only with extraordinary circumstances', () => {
    expect(assessPackage({ ...pk, who: 'me' }).state).toBe('needs_more_information'); expect(assessPackage({ ...pk, who: 'me', unavoidableAtDestination: true }).state).toBe('may_qualify'); expect(assessPackage({ ...pk, who: 'me', unavoidableAtDestination: false }).state).toBe('does_not_appear_to_qualify');
  });
});
const sb: SubFacts = { jurisdiction: 'UK', signedUpDate: '2026-11-20', chargedDate: '2026-11-25', today: '2026-11-26', cancelledBefore: false, onlineSignup: true, paidWith: 'credit_card', trialConverted: null };
describe('subscriptions (what applies today)', () => {
  it('UK: inside 14 days → may qualify; says the new regime is not law yet', () => { const r = assessSubscription(sb); expect(r.state).toBe('may_qualify'); expect(r.reasons.some((x) => /NOT law yet/.test(x.text))).toBe(true); });
  it('UK: outside 14 days and not cancelled → no statutory refund claimed', () => { expect(assessSubscription({ ...sb, signedUpDate: '2026-09-01' }).state).toBe('does_not_appear_to_qualify'); expect(assessSubscription({ ...sb, signedUpDate: '2026-09-01', cancelledBefore: true }).state).toBe('may_qualify'); });
  it('EU: weekend shift and the withdrawal-button note; US: ROSCA, no federal click-to-cancel claimed', () => {
    expect(assessSubscription({ ...sb, jurisdiction: 'EU', signedUpDate: '2026-11-14', today: '2026-11-26' }).deadlines[0]!.date).toBe('2026-11-30');
    const us = assessSubscription({ ...sb, jurisdiction: 'US' }); expect(us.reasons[0]!.text).toMatch(/no federal "click-to-cancel" rule/); expect(JSON.stringify(us)).not.toMatch(/must make canceling simple/i);
  });
  it('missing facts asked, all rule ids have sources', () => {
    expect(assessSubscription({ ...sb, cancelledBefore: null }).state).toBe('needs_more_information');
    for (const a of [assessPackage(pk), assessSubscription(sb), assessSubscription({ ...sb, jurisdiction: 'EU' }), assessSubscription({ ...sb, jurisdiction: 'US' })]) for (const r of a.reasons) expect(SOURCES[r.ruleId], r.ruleId).toBeTruthy();
  });
});
describe('damaged in transit + detection of new kinds', () => {
  it('arrived damaged adds the seller-risk rule', () => {
    const base = { jurisdiction: 'UK' as const, deliveryDate: '2026-11-10', defectNoticedDate: '2026-11-10', today: '2026-11-26', boughtFromBusiness: true, secondHand: false, repairOrReplaceAlreadyFailed: false, arrivedDamaged: true };
    expect(assessFaulty(base).reasons[0]!.ruleId).toBe('GOODS_UK_CRA_S29_RISK'); expect(assessFaulty({ ...base, jurisdiction: 'EU' }).reasons[0]!.ruleId).toBe('GOODS_EU_ART20_RISK');
  });
  it('detector ranks train/luggage/package/subscription', () => {
    expect(detectKinds('Your train was delayed by 75 minutes')[0]!.kind).toBe('rail_delay'); expect(detectKinds('My suitcase was damaged and the baggage claim desk gave me a property irregularity report')[0]!.kind).toBe('baggage_problem');
    expect(detectKinds('Your package holiday to the resort has been cancelled by the tour operator')[0]!.kind).toBe('package_holiday'); expect(detectKinds('Your free trial ended and the monthly subscription renewal was charged')[0]!.kind).toBe('subscription_charge');
  });
});
