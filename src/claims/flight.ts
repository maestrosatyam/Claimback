import type { ClaimAssessment, Basis } from './types';
import { EU_MEMBER_ISO, greatCircleKm, lookupAirport } from './airports';

export const FLIGHT_RULES_VERSION = 'flight-2026-11-26 (sources: docs/SOURCES.md)';

export type Disruption = 'delay' | 'cancellation' | 'denied_boarding';
export interface FlightFacts {
  regime: 'EU' | 'UK';
  origin: string; destination: string;
  disruption: Disruption;
  /** Minutes the passenger arrived at the FINAL destination later than scheduled. */
  arrivalDelayMinutes: number | null;
  /** Cancellation only: days before departure the passenger was told. */
  noticeDays: number | null;
  /** Cancellation only: re-routing offered, departing at most N minutes before / arriving at most M after schedule. */
  reroute: { departEarlyMinutes: number; arriveLateMinutes: number } | null;
  departsFromRegimeArea: boolean | null;
  arrivesInRegimeAreaOnRegimeCarrier: boolean | null;
  /** What the airline says caused it. 'unknown' keeps the outcome open; the app never decides this. */
  airlineCitedExtraordinary: boolean | 'unknown';
  paidTicketNormalFare: boolean | null;
}

const EUR = [250, 400, 600] as const, GBP = [220, 350, 520] as const;

export function bandIndex(km: number, intraEU: boolean): 0 | 1 | 2 {
  if (km <= 1500) return 0;
  if (km <= 3500 || intraEU) return 1;
  return 2;
}

export function assessFlight(f: FlightFacts): ClaimAssessment {
  const a = lookupAirport(f.origin), b = lookupAirport(f.destination);
  const missing: string[] = [], reasons: Basis[] = [];
  const base: ClaimAssessment = { kind: 'flight_disruption', jurisdiction: f.regime, state: 'needs_more_information', estimate: null, facts: [], reasons, missing, deadlines: [], evidenceToGather: [], rulesVersion: FLIGHT_RULES_VERSION };
  if (!a) missing.push(`Origin airport code "${f.origin}" not recognised`);
  if (!b) missing.push(`Destination airport code "${f.destination}" not recognised`);
  if (f.departsFromRegimeArea === null) missing.push(`Did the flight depart from ${f.regime === 'EU' ? 'an EU member state' : 'the UK'}?`);
  if (f.departsFromRegimeArea === false && f.arrivesInRegimeAreaOnRegimeCarrier === null) missing.push(`Did it arrive in ${f.regime === 'EU' ? 'the EU' : 'the UK'} on a ${f.regime === 'EU' ? 'EU' : 'UK'} airline?`);
  if (f.disruption === 'delay' && f.arrivalDelayMinutes === null) missing.push('How late did you arrive at your final destination?');
  if (f.disruption === 'cancellation' && f.noticeDays === null) missing.push('How many days before departure were you told about the cancellation?');
  if (missing.length || !a || !b) return base;

  const km = Math.round(greatCircleKm(a, b));
  const intraEU = f.regime === 'EU' && EU_MEMBER_ISO.has(a.country) && EU_MEMBER_ISO.has(b.country);
  base.facts = [{ label: 'Route', value: `${a.iata} → ${b.iata}` }, { label: 'Great-circle distance', value: `${km} km` }, { label: 'Disruption', value: f.disruption }];

  const covered = f.departsFromRegimeArea === true || f.arrivesInRegimeAreaOnRegimeCarrier === true;
  if (!covered) {
    reasons.push({ ruleId: f.regime === 'EU' ? 'FLIGHT_EU261_SCOPE' : 'FLIGHT_UK261_SCOPE', text: 'The rules apply to flights departing from the area, or arriving in it on an airline of the area. From your answers neither seems true.' });
    return { ...base, state: 'does_not_appear_to_qualify' };
  }
  if (f.paidTicketNormalFare === false) { missing.push('Was your ticket a normal paid fare (not a free or heavily reduced one)?'); return base; }

  let eligible = false;
  if (f.disruption === 'delay') {
    const d = f.arrivalDelayMinutes ?? 0;
    eligible = f.regime === 'EU' ? d >= 180 : d > 180; // Your Europe: "3 hours or more"; CAA: "more than three hours"
    reasons.push({ ruleId: 'FLIGHT_DELAY_3H', text: `Compensation for a delay depends on arriving ${f.regime === 'EU' ? 'at least' : 'more than'} 3 hours late at your final destination. You reported ${d} minutes.` });
  } else if (f.disruption === 'denied_boarding') {
    eligible = true;
    reasons.push({ ruleId: 'FLIGHT_DENIED_BOARDING', text: 'Involuntary denied boarding can give a right to compensation if you had a confirmed booking and checked in on time.' });
  } else {
    const n = f.noticeDays ?? 0;
    if (n >= 14) { eligible = false; reasons.push({ ruleId: 'FLIGHT_CANCEL_NOTICE', text: 'Told 14 or more days ahead: compensation is normally not due.' }); }
    else {
      const r = f.reroute;
      const [early, late] = n >= 7 ? [120, 240] : [60, 120];
      // Reg 261 Art 5(1)(c): departure no more than `early` before, arrival LESS than `late` after schedule
      eligible = !(r && r.departEarlyMinutes <= early && r.arriveLateMinutes < late);
      reasons.push({ ruleId: 'FLIGHT_CANCEL_NOTICE', text: r ? `Told ${n} day(s) ahead; the alternative you reported ${eligible ? 'did not' : 'did'} fall within the time limits that remove compensation.` : `Told ${n} day(s) ahead with no suitable alternative reported.` });
    }
  }
  if (!eligible) return { ...base, state: 'does_not_appear_to_qualify' };

  let idx = bandIndex(km, intraEU);
  let amount = (f.regime === 'EU' ? EUR : GBP)[idx];
  if (f.disruption === 'delay' && idx === 2 && !intraEU && (f.arrivalDelayMinutes ?? 0) < 240) {
    amount = amount / 2; // >3,500 km: EUR 300 / GBP 260 when 3-4 hours late (Your Europe table; CAA page)
    reasons.push({ ruleId: 'FLIGHT_LONG_HAUL_3_4H', text: 'On flights over 3,500 km, a delay of 3 to 4 hours is compensated at the lower amount.' });
  }
  if (f.disruption === 'cancellation' && f.reroute) {
    const lim = [120, 180, 240][idx]!;
    if (f.reroute.arriveLateMinutes <= lim) { amount = amount / 2; reasons.push({ ruleId: 'FLIGHT_REDUCTION_50', text: 'If you were re-routed and arrived within the time limit for this distance, the airline may reduce compensation by half.' }); }
  }
  const ex = f.airlineCitedExtraordinary;
  reasons.push({ ruleId: 'FLIGHT_EXTRAORDINARY', text: ex === true ? 'The airline says extraordinary circumstances caused this. If proven, compensation is not due; routine technical faults generally do not count. This tool cannot decide that.' : 'Airlines can refuse if they prove "extraordinary circumstances". This tool cannot decide that for you.' });
  return {
    ...base,
    state: 'may_qualify',
    estimate: { amount, currency: f.regime === 'EU' ? 'EUR' : 'GBP', note: `Estimate for ${km} km under ${f.regime === 'EU' ? 'Regulation (EC) 261/2004' : 'UK261'}; not a guarantee. The EU reform (Regulation 2026/2202) applies only from 23 October 2027.` },
    deadlines: [{ label: 'Time limit to claim', date: null, note: 'National time limits apply — often 1–6 years (England & Wales: 6 years per the CAA); claim promptly. For flights from 23 Oct 2027 the EU reform adds a nine-month deadline to submit the request.' }],
    evidenceToGather: ['Booking confirmation and boarding pass', 'Screenshot of the airline delay/cancellation message', 'Actual arrival time (airport or flight tracker record)', 'Receipts for meals, hotel or transport you paid for during the disruption'],
  };
}
