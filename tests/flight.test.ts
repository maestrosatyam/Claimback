import { describe, it, expect } from 'vitest';
import { assessFlight, bandIndex, type FlightFacts } from '../src/claims/flight';
import { greatCircleKm, lookupAirport } from '../src/claims/airports';

const base: FlightFacts = { regime: 'EU', origin: 'MAD', destination: 'FRA', disruption: 'delay', arrivalDelayMinutes: 200, noticeDays: null, reroute: null, departsFromRegimeArea: true, arrivesInRegimeAreaOnRegimeCarrier: null, airlineCitedExtraordinary: 'unknown', paidTicketNormalFare: true };

describe('airports/distance', () => {
  it('known airports and plausible distance', () => {
    const d = greatCircleKm(lookupAirport('LHR')!, lookupAirport('JFK')!);
    expect(d).toBeGreaterThan(5500); expect(d).toBeLessThan(5600);
    expect(lookupAirport('zzz')).toBeNull();
  });
});
describe('EU261 bands', () => {
  it('bands', () => { expect(bandIndex(1500, false)).toBe(0); expect(bandIndex(1501, false)).toBe(1); expect(bandIndex(3500, false)).toBe(1); expect(bandIndex(3501, false)).toBe(2); expect(bandIndex(2500, true)).toBe(1); expect(bandIndex(3800, true)).toBe(1); });
});
describe('long-haul and thresholds (Your Europe table and CAA page, see docs/SOURCES.md)', () => {
  it('LHR-JFK UK261: 3-4h = GBP 260, over 4h = GBP 520', () => {
    const f = { ...base, regime: 'UK' as const, origin: 'LHR', destination: 'JFK' };
    expect(assessFlight({ ...f, arrivalDelayMinutes: 200 }).estimate?.amount).toBe(260);
    expect(assessFlight({ ...f, arrivalDelayMinutes: 241 }).estimate?.amount).toBe(520);
  });
  it('MAD-JFK EU: 3-4h = EUR 300, 4h+ = EUR 600', () => {
    const f = { ...base, origin: 'MAD', destination: 'JFK' };
    expect(assessFlight({ ...f, arrivalDelayMinutes: 200 }).estimate?.amount).toBe(300);
    expect(assessFlight({ ...f, arrivalDelayMinutes: 240 }).estimate?.amount).toBe(600);
  });
  it('threshold: EU 3h or more, UK more than 3h', () => {
    expect(assessFlight({ ...base, arrivalDelayMinutes: 180 }).state).toBe('may_qualify');
    expect(assessFlight({ ...base, regime: 'UK', origin: 'LHR', destination: 'AMS', arrivalDelayMinutes: 180 }).state).toBe('does_not_appear_to_qualify');
  });
  it('cancel 7-14 days: reroute must arrive LESS than 4h after (240 min is not enough)', () => {
    const c = { ...base, disruption: 'cancellation' as const, noticeDays: 10 };
    expect(assessFlight({ ...c, reroute: { departEarlyMinutes: 60, arriveLateMinutes: 239 } }).state).toBe('does_not_appear_to_qualify');
    expect(assessFlight({ ...c, reroute: { departEarlyMinutes: 60, arriveLateMinutes: 240 } }).state).toBe('may_qualify');
  });
});
describe('assessFlight', () => {
  it('MAD-ATH (~2,370 km, intra-EU) 3h+ delay: EUR 400; MAD-FRA (<1,500 km): EUR 250', () => {
    expect(assessFlight({ ...base, destination: 'FRA' }).estimate?.amount).toBe(250);
    const r = assessFlight({ ...base, destination: 'ATH' }); expect(r.state).toBe('may_qualify'); expect(r.estimate?.amount).toBe(400); expect(r.estimate?.currency).toBe('EUR');
  });
  it('under 3h arrival delay does not appear to qualify', () => { expect(assessFlight({ ...base, arrivalDelayMinutes: 179 }).state).toBe('does_not_appear_to_qualify'); });
  it('missing facts => needs_more_information, no estimate', () => { const r = assessFlight({ ...base, arrivalDelayMinutes: null }); expect(r.state).toBe('needs_more_information'); expect(r.estimate).toBeNull(); });
  it('outside scope when neither departing nor EU carrier arriving', () => { expect(assessFlight({ ...base, departsFromRegimeArea: false, arrivesInRegimeAreaOnRegimeCarrier: false }).state).toBe('does_not_appear_to_qualify'); });
  it('cancellation with 14+ days notice: no', () => { expect(assessFlight({ ...base, disruption: 'cancellation', noticeDays: 14 }).state).toBe('does_not_appear_to_qualify'); });
  it('cancellation 3 days notice no reroute: yes', () => { expect(assessFlight({ ...base, disruption: 'cancellation', noticeDays: 3 }).state).toBe('may_qualify'); });
  it('UK regime uses GBP', () => { const r = assessFlight({ ...base, regime: 'UK', origin: 'LHR', destination: 'AMS', departsFromRegimeArea: true }); expect(r.estimate?.currency).toBe('GBP'); expect(r.estimate?.amount).toBe(220); });
  it('never claims certainty and always lists the extraordinary-circumstances caveat', () => { const r = assessFlight(base); expect(JSON.stringify(r)).not.toMatch(/guarantee(d)? (you|compensation)|you will (win|receive)/i); expect(r.reasons.some((x) => x.ruleId === 'FLIGHT_EXTRAORDINARY')).toBe(true); });
});
