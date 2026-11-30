import type { ClaimKind, Jurisdiction } from './types';
import { lookupAirport, EU_MEMBER_ISO } from './airports';

export interface Candidate { kind: ClaimKind; score: number; why: string[] }

const SIGNALS: { kind: ClaimKind; re: RegExp; w: number; why: string }[] = [
  { kind: 'flight_disruption', re: /\b(flight|boarding pass|departure|arrival|airline|airways|gate|terminal|cancelled flight|denied boarding|overbooked)\b/i, w: 2, why: 'mentions a flight' },
  { kind: 'flight_disruption', re: /\b[A-Z]{3}\s?(?:to|→|->|-|–)\s?[A-Z]{3}\b/, w: 3, why: 'has an airport pair' },
  { kind: 'flight_disruption', re: /\b(?:[A-Z]{2}|[A-Z]\d|\d[A-Z])\s?\d{2,4}\b.*\b(delayed|cancel(?:led|ed)|rebook)/i, w: 2, why: 'flight number with delay/cancel' },
  { kind: 'flight_disruption', re: /\b(delayed|cancel(?:led|ed)|later than planned|late arrival)\b/i, w: 1, why: 'delay or cancellation wording' },
  { kind: 'order_not_delivered', re: /\b(order (?:confirmation|placed|number|#)|your order|estimated delivery|expected delivery|dispatch(?:ed)?|shipped|tracking)\b/i, w: 2, why: 'order/shipping wording' },
  { kind: 'order_not_delivered', re: /\b(not (?:yet )?(?:arrived|delivered|received)|still waiting|hasn.t arrived|never arrived|missing parcel)\b/i, w: 3, why: 'says it has not arrived' },
  { kind: 'faulty_goods', re: /\b(faulty|defective|broken|stopped working|doesn.t work|not as described|damaged|stopped charging|cracked)\b/i, w: 3, why: 'describes a fault' },
  { kind: 'faulty_goods', re: /\b(delivered|delivery confirmation|signed for)\b/i, w: 1, why: 'delivery confirmation' },
  { kind: 'withdrawal_14_day', re: /\b(return|cancel|withdraw|changed my mind|send (?:it )?back|refund)\b.*\b(14[- ]day|cooling[- ]off|within 14 days)\b|\b(14[- ]day|cooling[- ]off) (?:return|cancel|right)/i, w: 3, why: 'mentions the 14-day right' },
  { kind: 'withdrawal_14_day', re: /\b(return policy|returns?:|you can cancel within)\b/i, w: 2, why: 'returns wording' },
  { kind: 'rail_delay', re: /\b(train|railway|rail|platform|intercity|delay repay|london overground|national rail|eurostar|tgv)\b/i, w: 3, why: 'mentions a train' },
  { kind: 'rail_delay', re: /\b(train|rail)\b.*\b(delay|late|cancel)/i, w: 2, why: 'train delay wording' },
  { kind: 'baggage_problem', re: /\b(luggage|baggage|suitcase|checked bag|property irregularity|mishandled|baggage claim)\b/i, w: 4, why: 'mentions luggage' },
  { kind: 'baggage_problem', re: /\b(bag|luggage|suitcase)\b.*\b(lost|delayed|damaged|missing|never arrived|broken)\b/i, w: 2, why: 'luggage problem wording' },
  { kind: 'package_holiday', re: /\b(package holiday|package tour|holiday package|tour operator|atol|all[- ]inclusive|holiday cancelled|resort)\b/i, w: 4, why: 'mentions a package holiday' },
  { kind: 'subscription_charge', re: /\b(subscription|free trial|auto[- ]?renew|renewal|membership|recurring|billed monthly|cancel anytime)\b/i, w: 4, why: 'mentions a subscription or trial' },
  { kind: 'consumer_forum', re: /\b(consumer (?:forum|court|commission)|district commission|e-?jagriti|e-?daakhil|consumer protection act|ncdrc|legal notice)\b/i, w: 6, why: 'mentions the consumer commission' },
  { kind: 'general_complaint', re: /\b(concert|festival|gig|event|show|tickets?)\b.*\b(cancel(?:led|ed)|postponed|rescheduled|refund)/i, w: 4, why: 'cancelled event or ticket' },
  { kind: 'unauthorised_charge', re: /\b(debited|deducted|upi|imps|neft|payment failed|transaction failed|failed transaction)\b/i, w: 3, why: 'bank or UPI payment wording' },
  { kind: 'unauthorised_charge', re: /\b(statement|transaction|card ending|charged|charge of|billing|purchase of|posted)\b/i, w: 1, why: 'statement/charge wording' },
  { kind: 'unauthorised_charge', re: /\b(don.t recognise|do not recognise|did not authori[sz]e|unauthori[sz]ed|fraud|dispute|wrong amount|charged twice|double charge)\b/i, w: 4, why: 'disputed charge wording' },
];

/** Deterministic, offline ranking. A model may refine it later; this alone makes the app useful with no AI. */
export function detectKinds(text: string): Candidate[] {
  const by = new Map<ClaimKind, Candidate>();
  for (const s of SIGNALS) { if (s.re.test(text)) { const c = by.get(s.kind) ?? { kind: s.kind, score: 0, why: [] }; c.score += s.w; c.why.push(s.why); by.set(s.kind, c); } }
  return [...by.values()].sort((a, b) => b.score - a.score);
}

export interface JurSuggestion { jurisdiction: Jurisdiction | null; why: string; certain: boolean }
const TLD: [RegExp, Jurisdiction][] = [[/\.co\.uk\b|\.uk\b/i, 'UK'], [/\.(?:de|fr|es|it|nl|ie|pt|at|be|pl|se|dk|fi|gr|cz|ro|hu)\b/i, 'EU']];

/** Suggests, never decides: the UI shows it as a one-tap pill. Order: airports > currency > domain > browser locale. */
export function suggestJurisdiction(text: string, locale = ''): JurSuggestion {
  const inAp = (cc: string) => cc === 'IN';
  const codes = [...text.matchAll(/\b([A-Z]{3})\b/g)].map((m) => lookupAirport(m[1]!)).filter((x): x is NonNullable<typeof x> => !!x);
  if (codes.length >= 2) {
    const [a, b] = codes as [NonNullable<typeof codes[0]>, NonNullable<typeof codes[0]>];
    if (inAp(a.country) && inAp(b.country)) return { jurisdiction: 'IN', why: 'an Indian domestic route', certain: false };
    if (a.country === 'GB') return { jurisdiction: 'UK', why: `departing from the UK (${a.iata})`, certain: false };
    if (EU_MEMBER_ISO.has(a.country) || EU_MEMBER_ISO.has(b.country)) return { jurisdiction: 'EU', why: 'the route touches the EU', certain: false };
    if (b.country === 'GB') return { jurisdiction: 'UK', why: `arriving in the UK (${b.iata})`, certain: false };
    if (a.country === 'US') return { jurisdiction: 'US', why: 'departing from the US', certain: false };
  }
  if (/₹|\bINR\b|\bRs\.?\s?\d|\+91|\.in\b|\b(dgca|upi|irctc|rbi|flipkart|myntra)\b/i.test(text)) return { jurisdiction: 'IN', why: 'rupee amounts or Indian references', certain: false };
  if (/£/.test(text)) return { jurisdiction: 'UK', why: 'amounts in £', certain: false };
  if (/\$/.test(text) && !/€|£/.test(text)) return { jurisdiction: 'US', why: 'amounts in $', certain: false };
  if (/€|\bEUR\b/.test(text)) return { jurisdiction: 'EU', why: 'amounts in €', certain: false };
  for (const [re, j] of TLD) if (re.test(text)) return { jurisdiction: j, why: 'website address', certain: false };
  const region = /-([A-Z]{2})$/i.exec(locale)?.[1]?.toUpperCase();
  if (region === 'GB') return { jurisdiction: 'UK', why: 'your browser region', certain: false };
  if (region === 'US') return { jurisdiction: 'US', why: 'your browser region', certain: false };
  if (region && EU_MEMBER_ISO.has(region)) return { jurisdiction: 'EU', why: 'your browser region', certain: false };
  return { jurisdiction: null, why: '', certain: false };
}

const EN = new Set(['the', 'and', 'to', 'of', 'a', 'in', 'is', 'was', 'your', 'you', 'for', 'on', 'with', 'has', 'have', 'not', 'it', 'be', 'that', 'this', 'we', 'our', 'will', 'are', 'at', 'from', 'by', 'as']);
/** Cheap stop-word heuristic: true when a reasonably long text has almost no common English words. */
export function looksNonEnglish(text: string): boolean {
  const words = text.toLowerCase().match(/[\p{L}']+/gu) ?? [];
  if (words.length < 12) return false;
  return words.filter((w) => EN.has(w)).length / words.length < 0.08;
}
