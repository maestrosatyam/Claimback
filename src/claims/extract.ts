import { parseDay, fmt } from './dates';
import { lookupAirport } from './airports';
import type { ClaimKind } from './types';

/** Fields the local/cloud model may propose. Everything is a proposal the user must confirm in the form. */
export const FIELD_SPECS = {
  flight_disruption: ['origin_iata', 'destination_iata', 'flight_date', 'scheduled_arrival_date', 'delay_minutes', 'cancellation_notice_date', 'amount', 'currency'],
  order_not_delivered: ['order_date', 'promised_delivery_date', 'merchant', 'amount', 'currency'],
  faulty_goods: ['delivery_date', 'defect_noticed_date', 'merchant', 'amount', 'currency'],
  withdrawal_14_day: ['order_date', 'delivery_date', 'merchant', 'amount', 'currency'],
  unauthorised_charge: ['statement_date', 'merchant', 'amount', 'currency'],
  rail_delay: ['journey_date', 'delay_minutes', 'merchant', 'amount', 'currency'],
  baggage_problem: ['flight_date', 'received_date', 'merchant', 'amount', 'currency'],
  package_holiday: ['cancellation_date', 'merchant', 'amount', 'currency'],
  subscription_charge: ['signup_date', 'charge_date', 'merchant', 'amount', 'currency'],
  general_complaint: ['incident_date', 'merchant', 'amount', 'currency'],
  consumer_forum: ['cause_date', 'merchant', 'amount', 'currency'],
} as const satisfies Record<ClaimKind, readonly string[]>;
export type FieldName<K extends ClaimKind = ClaimKind> = (typeof FIELD_SPECS)[K][number];
export type Status = 'verified_in_text' | 'read_from_image_unverified' | 'not_found_in_text' | 'invalid';

export interface RawExtraction { fields: { name: string; value: string; quote: string }[] }
export interface Extracted { name: string; value: string; quote: string; status: Status; note?: string }
export class ExtractionSchemaError extends Error {}

export function parseExtraction(text: string, kind: ClaimKind): RawExtraction {
  let v: unknown;
  try { v = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { throw new ExtractionSchemaError('not JSON'); }
  const o = v as { fields?: unknown };
  if (!o || typeof o !== 'object' || Object.keys(o).some((k) => k !== 'fields') || !Array.isArray(o.fields) || o.fields.length > 20) throw new ExtractionSchemaError('bad shape');
  const allowed: readonly string[] = FIELD_SPECS[kind];
  for (const f of o.fields) {
    if (!f || typeof f.name !== 'string' || typeof f.value !== 'string' || typeof f.quote !== 'string' || !allowed.includes(f.name)) throw new ExtractionSchemaError('bad field');
    if (f.value.length > 120 || f.quote.length > 300) throw new ExtractionSchemaError('field too long');
  }
  return o as RawExtraction;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
/** Accepts ISO and unambiguous "12 Nov 2026"/"Nov 12, 2026". Rejects 01/02/2026-style dates (day/month order is unknowable). */
export function normaliseDate(s: string): string | null {
  const t = s.trim();
  if (parseDay(t)) return t;
  let m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(t);
  let d: number, mo: number | undefined, y: number;
  if (m) { d = +m[1]!; mo = MONTHS[m[2]!.slice(0, 4).toLowerCase()] ?? MONTHS[m[2]!.slice(0, 3).toLowerCase()]; y = +m[3]!; }
  else { m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(t); if (!m) return null; mo = MONTHS[m[1]!.slice(0, 4).toLowerCase()] ?? MONTHS[m[1]!.slice(0, 3).toLowerCase()]; d = +m[2]!; y = +m[3]!; }
  if (!mo) return null;
  const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return parseDay(iso) ? iso : null;
}

export const normaliseAmount = (s: string): string | null => {
  const t = s.trim().replace(/[^\d.,\s-]/g, '').trim();
  // European decimal comma: "58,50" (comma + exactly 2 digits at the end, no dot) is a decimal, not a thousands separator.
  const eu = /^(\d{1,3}(?:[.\s]\d{3})*|\d+),(\d{1,2})$/.exec(t);
  if (eu) return `${eu[1]!.replace(/[.\s]/g, '')}.${eu[2]}`;
  const m = /^(\d{1,3}(?:[,\s]\d{3})*|\d+)(?:\.(\d{1,2}))?$/.exec(t);
  return m ? `${m[1]!.replace(/[,\s]/g, '')}${m[2] ? '.' + m[2] : ''}` : null;
};

function normalise(name: string, value: string): { value: string; ok: boolean; note?: string } {
  if (name.endsWith('_date')) { const d = normaliseDate(value); return d ? { value: d, ok: true } : { value, ok: false, note: 'Could not read this date unambiguously — please type it as YYYY-MM-DD.' }; }
  if (name.endsWith('_iata')) { const c = value.trim().toUpperCase(); return lookupAirport(c) ? { value: c, ok: true } : { value, ok: false, note: 'Not a known airport code.' }; }
  if (name === 'delay_minutes') { const n = Number(value); return Number.isInteger(n) && n >= 0 && n < 7 * 24 * 60 ? { value: String(n), ok: true } : { value, ok: false, note: 'Expected whole minutes.' }; }
  if (name === 'amount') { const a = normaliseAmount(value); return a ? { value: a, ok: true } : { value, ok: false, note: 'Could not read an amount.' }; }
  if (name === 'currency') { const c = value.trim().toUpperCase(); return /^(EUR|GBP|USD|INR)$/.test(c) ? { value: c, ok: true } : { value: c, ok: false, note: 'Only EUR, GBP, USD and INR are supported.' }; }
  return { value: value.trim(), ok: value.trim().length > 0 };
}

/**
 * Text path: the model's quote must occur verbatim in the source, else the field is marked not_found_in_text (still shown,
 * never silently trusted). Image path: nothing is verifiable against bytes, so every field is read_from_image_unverified.
 * Later duplicates of the same field are ignored (first wins) so a model cannot flip a value by repeating it.
 */
export function validateExtraction(raw: RawExtraction, source: { kind: 'text'; text: string } | { kind: 'image' }): Extracted[] {
  const seen = new Set<string>(); const out: Extracted[] = [];
  for (const f of raw.fields) {
    if (seen.has(f.name)) continue; seen.add(f.name);
    const n = normalise(f.name, f.value);
    let status: Status;
    if (!n.ok) status = 'invalid';
    else if (source.kind === 'image') status = 'read_from_image_unverified';
    else status = f.quote && source.text.includes(f.quote) && f.quote.toLowerCase().includes(f.value.trim().toLowerCase()) ? 'verified_in_text' : 'not_found_in_text';
    out.push({ name: f.name, value: n.value, quote: f.quote, status, note: n.note });
  }
  return out;
}

export { fmt };
