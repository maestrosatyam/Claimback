import { describe, it, expect } from 'vitest';
import { assessFlightUS, assessRail, assessBaggage, type FlightUSFacts, type RailFacts, type BagFacts } from '../src/claims/transport';
import { compute } from '../src/ui/forms';
import { SOURCES } from '../src/claims/sources';

const us: FlightUSFacts = { origin: 'JFK', destination: 'LAX', disruption: 'denied_boarding', arrivalDelayMinutes: 90, noAlternateOffered: false, fare: 300, oversold: true };
describe('US airlines (14 CFR 250.5 / 260)', () => {
  it('domestic bump 1-2h late: 200% capped at $1,075', () => { expect(assessFlightUS(us).estimate?.amount).toBe(600); expect(assessFlightUS({ ...us, fare: 900 }).estimate?.amount).toBe(1075); });
  it('domestic bump 2h+ or no alternate: 400% capped at $2,150', () => { expect(assessFlightUS({ ...us, arrivalDelayMinutes: 150 }).estimate?.amount).toBe(1200); expect(assessFlightUS({ ...us, noAlternateOffered: true, fare: 800 }).estimate?.amount).toBe(2150); });
  it('within 1 hour: nothing; international thresholds 1h/4h', () => {
    expect(assessFlightUS({ ...us, arrivalDelayMinutes: 60 }).state).toBe('does_not_appear_to_qualify');
    const intl = { ...us, origin: 'JFK', destination: 'LHR' }; expect(assessFlightUS({ ...intl, arrivalDelayMinutes: 200 }).estimate?.amount).toBe(600); expect(assessFlightUS({ ...intl, arrivalDelayMinutes: 250 }).estimate?.amount).toBe(1200);
  });
  it('not oversold / missing fare / non-US route', () => { expect(assessFlightUS({ ...us, oversold: false }).state).toBe('does_not_appear_to_qualify'); expect(assessFlightUS({ ...us, fare: null }).state).toBe('needs_more_information'); expect(assessFlightUS({ ...us, origin: 'MAD', destination: 'ATH' }).state).toBe('outside_scope'); });
  it('cancellation: refund right, no invented cash compensation; delay needs 3h/6h', () => {
    const c = assessFlightUS({ ...us, disruption: 'cancellation' }); expect(c.state).toBe('may_qualify'); expect(c.estimate).toBeNull();
    expect(assessFlightUS({ ...us, disruption: 'delay', arrivalDelayMinutes: 179 }).state).toBe('does_not_appear_to_qualify'); expect(assessFlightUS({ ...us, disruption: 'delay', arrivalDelayMinutes: 180 }).state).toBe('may_qualify');
    expect(assessFlightUS({ ...us, origin: 'JFK', destination: 'LHR', disruption: 'delay', arrivalDelayMinutes: 300 }).state).toBe('does_not_appear_to_qualify');
  });
});
const rail: RailFacts = { jurisdiction: 'EU', delayMinutes: 75, price: 80, ticket: 'single', journeyDate: '2026-11-10', today: '2026-11-26', knewBeforeBuying: null, refundTaken: null, currency: 'EUR' };
describe('rail', () => {
  it('EU: 25% at 60-119, 50% at 120+, none below 60, none if refunded or known in advance', () => {
    expect(assessRail(rail).estimate?.amount).toBe(20); expect(assessRail({ ...rail, delayMinutes: 120 }).estimate?.amount).toBe(40);
    expect(assessRail({ ...rail, delayMinutes: 59 }).state).toBe('does_not_appear_to_qualify'); expect(assessRail({ ...rail, refundTaken: true }).state).toBe('does_not_appear_to_qualify'); expect(assessRail({ ...rail, knewBeforeBuying: true }).state).toBe('does_not_appear_to_qualify');
    expect(assessRail({ ...rail, ticket: 'return_one_leg', delayMinutes: 130 }).estimate?.amount).toBe(20); // half of 80, 50%
  });
  it('UK: 28-day window from journey; 60+ min at least 50% minimum shown; season outside scope', () => {
    const uk = { ...rail, jurisdiction: 'UK' as const, currency: 'GBP' }; const r = assessRail(uk);
    expect(r.state).toBe('may_qualify'); expect(r.deadlines[0]!.date).toBe('2026-12-08'); expect(r.estimate!.amount).toBeGreaterThanOrEqual(40);
    expect(assessRail({ ...uk, journeyDate: '2026-10-01' }).reasons.some((x) => x.ruleId === 'RAIL_UK_CLAIM_DEADLINE')).toBe(true);
    expect(assessRail({ ...uk, ticket: 'season' }).state).toBe('outside_scope'); expect(assessRail({ ...uk, delayMinutes: null }).state).toBe('needs_more_information');
  });
});
const bag: BagFacts = { jurisdiction: 'UK', problem: 'damaged', arrivalDate: '2026-11-10', receivedDate: '2026-11-10', today: '2026-11-14', hoursDelayed: null, international: null, feePaid: null, reportFiled: null };
describe('baggage', () => {
  it('damage: 7-day written complaint, expired after; delay: 21 days', () => {
    expect(assessBaggage(bag).deadlines[0]!.date).toBe('2026-11-17'); expect(assessBaggage({ ...bag, today: '2026-11-18' }).state).toBe('does_not_appear_to_qualify');
    expect(assessBaggage({ ...bag, problem: 'delayed' }).deadlines[0]!.date).toBe('2026-12-01'); expect(assessBaggage({ ...bag, problem: 'delayed', today: '2026-12-02' }).state).toBe('does_not_appear_to_qualify');
  });
  it('US fee refund only past 12h domestic / 15h international with a report; needs answers first', () => {
    const u: BagFacts = { ...bag, jurisdiction: 'US', problem: 'delayed', hoursDelayed: 14, international: false, feePaid: 35, reportFiled: true };
    expect(assessBaggage(u).estimate?.amount).toBe(35); expect(assessBaggage({ ...u, international: true }).estimate).toBeNull(); expect(assessBaggage({ ...u, hoursDelayed: 11 }).estimate).toBeNull();
    expect(assessBaggage({ ...u, reportFiled: false }).estimate).toBeNull(); expect(assessBaggage({ ...u, reportFiled: null }).state).toBe('needs_more_information');
  });
  it('never invents a liability figure in code; all rule ids have a cited source', () => {
    for (const a of [assessBaggage(bag), assessFlightUS(us), assessRail(rail)]) for (const r of a.reasons) expect(SOURCES[r.ruleId], r.ruleId).toBeTruthy();
  });
});
describe('form wiring for the new kinds', () => {
  it('compute() routes US flights, rail and baggage', () => {
    expect(compute('flight_disruption', 'US', { jurisdiction: 'US', origin: 'JFK', destination: 'LAX', disruption: 'denied_boarding', oversold: 'yes', delay: '90', fare: '300' }, '2026-11-26').estimate?.amount).toBe(600);
    expect(compute('rail_delay', 'EU', { jurisdiction: 'EU', journeyDate: '2026-11-10', delay: '130', ticket: 'single', price: '60' }, '2026-11-26').estimate?.amount).toBe(30);
    expect(compute('baggage_problem', 'UK', { jurisdiction: 'UK', problem: 'delayed', arrivalDate: '2026-11-10', receivedDate: '2026-11-12' }, '2026-11-14').deadlines[0]!.date).toBe('2026-12-03');
  });
});
