import type { Extracted } from './extract';
import { normaliseAmount, normaliseDate } from './extract';

const DATE = String.raw`(\d{4}-\d{2}-\d{2}|\d{1,2} [A-Za-z]{3,9} \d{4}|[A-Za-z]{3,9} \d{1,2}, \d{4})`;
const first = (t: string, re: RegExp) => { const m = re.exec(t); return m ? { value: m[1]!, quote: m[0] } : null; };
const mk = (name: string, v: { value: string; quote: string } | null): Extracted[] => (v ? [{ name, value: v.value, quote: v.quote, status: 'verified_in_text' }] : []);

/** Fixed regex/keyword baseline (no AI): what a conventional rules-only form-filler would do. Not tuned on the corpus beyond obvious label words. */
const WORDNUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
/** "250 minutes later", "5 hours late", "3 h 20 min after", "three hours and ten minutes late" → minutes. */
export function parseDelayMinutes(t: string): { value: string; quote: string } | null {
  const num = '(\\d+(?:\\.\\d+)?|' + Object.keys(WORDNUM).join('|') + ')';
  const re = new RegExp(num + '\\s*(?:hours?|hrs?|h)\\b(?:\\s*(?:and\\s*)?' + num + '\\s*(?:minutes?|mins?|m)\\b)?\\s*(?:later|late|delay|after|behind)|' + num + '\\s*(?:minutes?|mins?)\\s*(?:later|late|delay|after|behind)', 'i');
  const m = re.exec(t); if (!m) return null;
  const n = (x?: string) => (x === undefined ? NaN : WORDNUM[x.toLowerCase()] ?? Number(x));
  const mins = m[3] !== undefined ? n(m[3]) : m[1] !== undefined ? n(m[1]) * 60 + (m[2] !== undefined ? n(m[2]) : 0) : NaN;
  return Number.isFinite(mins) ? { value: String(Math.round(mins)), quote: m[0] } : null;
}

export function regexExtract(kind: string, t: string): Extracted[] {
  const D = (label: string) => { const v = first(t, new RegExp(`(?:${label})[^\\n\\d]{0,20}${DATE}`, 'i')); return v && normaliseDate(v.value) ? { ...v, value: normaliseDate(v.value)! } : null; };
  const rawAmt = first(t, /(?:EUR|GBP|USD|INR|€|£|\$|₹|Rs\.?)\s?(\d{1,3}(?:[,.]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)/);
  const normAmt = rawAmt ? normaliseAmount(rawAmt.value) : null;
  const amount = rawAmt && normAmt ? { value: normAmt, quote: rawAmt.quote } : null;
  const cur = /₹|\bINR\b|\bRs\.?\s?\d/.test(t) ? 'INR' : /£/.test(t) ? 'GBP' : /\$/.test(t) ? 'USD' : /€|EUR/.test(t) ? 'EUR' : null;
  const out: Extracted[] = [];
  if (kind === 'order_not_delivered') out.push(...mk('order_date', D('order(?:ed)?(?: placed)?|placed')), ...mk('promised_delivery_date', D('estimated delivery|delivery by|arrives')));
  if (kind === 'faulty_goods') out.push(...mk('delivery_date', D('delivered')));
  if (kind === 'withdrawal_14_day') out.push(...mk('order_date', D('order date')), ...mk('delivery_date', D('delivered')));
  if (kind === 'unauthorised_charge') out.push(...mk('statement_date', D('statement date|transaction(?: date)?|debited on|dated|on')));
  if (kind === 'consumer_forum') out.push(...mk('cause_date', D('on|date|bought|purchased|happened|stopped working')));
  if (kind === 'flight_disruption') {
    const r = /\b([A-Z]{3}) to ([A-Z]{3})\b/.exec(t);
    if (r) out.push({ name: 'origin_iata', value: r[1]!, quote: r[0], status: 'verified_in_text' }, { name: 'destination_iata', value: r[2]!, quote: r[0], status: 'verified_in_text' });
    out.push(...mk('flight_date', D('scheduled|on')), ...mk('delay_minutes', parseDelayMinutes(t)), ...mk('cancellation_notice_date', D('informed you of this on')));
  }
  if (kind === 'rail_delay') out.push(...mk('journey_date', D('travel(?:led)?|journey|on|date')), ...mk('delay_minutes', parseDelayMinutes(t)));
  if (kind === 'package_holiday') out.push(...mk('cancellation_date', D('cancel(?:led|ed|lation)?|notified|informed')));
  if (kind === 'subscription_charge') out.push(...mk('charge_date', D('charged|billed|renewed|payment|charge date|on')), ...mk('signup_date', D('signed up|started|joined|trial started')));
  if (kind === 'baggage_problem') out.push(...mk('flight_date', D('flight|arrived|landed|arrival')), ...mk('received_date', D('received|delivered|returned')));
  if (amount) out.push({ name: 'amount', value: amount.value, quote: amount.quote, status: 'verified_in_text' });
  if (cur) out.push({ name: 'currency', value: cur, quote: cur, status: 'verified_in_text' });
  const co = extractCompany(t);
  if (kind !== 'flight_disruption' && co) out.push({ name: 'merchant', value: co, quote: co, status: 'verified_in_text' });
  return out;
}

/** Instant, offline, free pre-fill used by the app itself before any model runs (also the evaluation baseline). */
export const baselineExtract = regexExtract;


/** Booking / order / confirmation reference from the document itself (stays on the device). */
export function extractReference(t: string): string | null {
  const m = /\b(?:booking(?: ref(?:erence)?| code| number| no\.?)?|confirmation(?: code| number| no\.?)?|reservation(?: code| number)?|order(?: number| no\.?| id| #)?|PNR|reference(?: number| no\.?)?|ref\.?)\s*(?:is|:|#|-)?\s*([A-Z0-9][A-Z0-9-]{4,24})\b/i.exec(t);
  const v = m?.[1]; return v && /\d/.test(v) ? v.toUpperCase() : null;
}
/** Company name from labelled lines ("Seller: X", "Airline: X", "Operator: X", "Sold by X") or an "— X" heading. */
export function extractCompany(t: string): string | null {
  const m = /\b(?:[Ss]eller|[Oo]perator|[Aa]irline|[Cc]arrier|[Mm]erchant|[Cc]ompany|[Ss]old by|[Ss]hipped by|[Ff]rom|[Tt]our operator|[Oo]rganiser|[Oo]rganizer)\s*[:\-–]\s*([A-Z][\w&'’.]*(?:\s+[A-Z&][\w&'’.]*){0,3})/.exec(t) ?? /[—–-]\s*([A-Z][\w&'’.]*(?:\s+[A-Z&][\w&'’.]*){0,3})\s*(?:\(|\n|$)/.exec(t.split('\n')[0] ?? '');
  const m2 = m ?? /\b(?:paid|bought|ordered|purchased|booked)\b[^.\n]{0,80}?\b(?:at|from|with)\s+([A-Z][\w&'’.]*(?:\s+[A-Z&][\w&'’.]*){0,3})/.exec(t);
  const v = m2?.[1]?.replace(/\s*\((?:fictional|example)[^)]*\)?$/i, '').trim(); return v && v.length >= 3 && !/^(Your|The|This|Dear|Hello)$/i.test(v) ? v : null;
}
/** "Item: desk lamp" */
export function extractItem(t: string): string | null { return /\bItem\s*:\s*([^\n]{2,60})/i.exec(t)?.[1]?.trim() ?? null; }
