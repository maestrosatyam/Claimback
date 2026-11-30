import { describe, it, expect } from 'vitest';
import { assessFlight, type FlightFacts } from '../src/claims/flight';
import { assessOrder } from '../src/claims/consumer';
import { draftMessage, validatePolish } from '../src/claims/draft';
import { SOURCES } from '../src/claims/sources';

const ff: FlightFacts = { regime: 'EU', origin: 'MAD', destination: 'ATH', disruption: 'delay', arrivalDelayMinutes: 250, noticeDays: null, reroute: null, departsFromRegimeArea: true, arrivesInRegimeAreaOnRegimeCarrier: null, airlineCitedExtraordinary: 'unknown', paidTicketNormalFare: true };
describe('draft + polish guard', () => {
  const a = assessFlight(ff);
  const t = draftMessage(a, { merchantOrAirline: 'Example Air', amountText: null, extra: { flightDate: '2026-11-12', delay: '4 hours 10 minutes' } }, 'neutral');
  it('draft contains computed facts and placeholders, never invents contacts', () => {
    expect(t).toContain('400 EUR'); expect(t).toContain('[Your name]'); expect(t).not.toMatch(/https?:|@|\+\d{6}/);
  });
  it('polish: rejects an unchanged copy; accepts a real rewrite that keeps facts', () => {
    expect(validatePolish(t, t)).toEqual({ ok: false, reason: 'did not change the wording' });
    const rewritten = 'Subject: Claim — [Booking or order reference]\n\nDear [Company name],\n\nOn 2026-11-12 I flew MAD → ATH ([Booking or order reference]) and reached my final destination 4 hours 10 minutes late.\nUnder Regulation (EC) No 261/2004 I believe the compensation owed is 400 EUR for a journey of 2378 km, and I would also like you to confirm what care and reimbursement applies to my costs.\n\nI would be grateful for your reply.\n\nKind regards,\n[Your name]\n[Your contact details]';
    expect(validatePolish(t, rewritten)).toEqual({ ok: true });
  });
  it('polish: pins legal terms (the live run turned "compensation" into "payout")', () => {
    const weak = t.replace('compensation provided for', 'payout outlined in').replace('I am claiming', 'I am requesting');
    expect(validatePolish(t, weak).ok).toBe(false);
  });
  it('polish: rejects changed amounts, dropped placeholders, links, threats', () => {
    expect(validatePolish(t, t.replace('400 EUR', '600 EUR') + ' extra wording here to differ sufficiently').ok).toBe(false);
    expect(validatePolish(t, t.replace('[Your name]', 'John')).ok).toBe(false);
    expect(validatePolish(t, t + ' See https://claim.example').ok).toBe(false);
    expect(validatePolish(t, t + ' We will sue you.').ok).toBe(false);
  });
  it('every rule id used by engines has a cited source', () => {
    const o = assessOrder({ jurisdiction: 'US', orderDate: '2026-09-01', promisedDate: null, today: '2026-11-26', delivered: false, timeWasEssential: false });
    for (const r of [...a.reasons, ...o.reasons]) expect(SOURCES[r.ruleId], r.ruleId).toBeTruthy();
  });
});
