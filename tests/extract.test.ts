import { describe, it, expect } from 'vitest';
import { parseExtraction, validateExtraction, normaliseDate, ExtractionSchemaError } from '../src/claims/extract';

describe('extraction validation', () => {
  const src = 'Your flight IB3170 from MAD to ATH on 12 Nov 2026 was cancelled. We told you on 3 Nov 2026.';
  it('parses date formats unambiguously, rejects dd/mm ambiguity', () => {
    expect(normaliseDate('12 Nov 2026')).toBe('2026-11-12'); expect(normaliseDate('Nov 12, 2026')).toBe('2026-11-12'); expect(normaliseDate('2026-11-12')).toBe('2026-11-12');
    expect(normaliseDate('01/02/2026')).toBeNull(); expect(normaliseDate('31 Feb 2026')).toBeNull();
  });
  it('amounts: US thousands, EU decimal comma, plain', () => {
    const a = (v: string) => validateExtraction({ fields: [{ name: 'amount', value: v, quote: v }] }, { kind: 'text', text: v })[0]!.value;
    expect(a('1,249.00')).toBe('1249.00'); expect(a('58,50')).toBe('58.50'); expect(a('1.249,50')).toBe('1249.50'); expect(a('24.99')).toBe('24.99'); expect(a('1,249')).toBe('1249');
  });
  it('verified vs not_found vs invalid; first duplicate wins', () => {
    const raw = parseExtraction(JSON.stringify({ fields: [
      { name: 'origin_iata', value: 'mad', quote: 'from MAD' }, { name: 'destination_iata', value: 'ATH', quote: 'to ATH' },
      { name: 'flight_date', value: '12 Nov 2026', quote: 'on 12 Nov 2026' }, { name: 'cancellation_notice_date', value: '3 Nov 2026', quote: 'We told you on 3 Nov 2026' },
      { name: 'delay_minutes', value: '250', quote: 'delayed 250 minutes' }, { name: 'origin_iata', value: 'JFK', quote: 'from JFK' },
    ] }), 'flight_disruption');
    const out = validateExtraction(raw, { kind: 'text', text: src });
    const by = Object.fromEntries(out.map((o) => [o.name, o]));
    expect(by.origin_iata).toMatchObject({ value: 'MAD', status: 'verified_in_text' });
    expect(by.flight_date).toMatchObject({ value: '2026-11-12', status: 'verified_in_text' });
    expect(by.delay_minutes!.status).toBe('not_found_in_text');
    expect(out.filter((o) => o.name === 'origin_iata')).toHaveLength(1);
  });
  it('image path never claims verification', () => {
    const raw = parseExtraction('{"fields":[{"name":"order_date","value":"2026-10-01","quote":"x"}]}', 'order_not_delivered');
    expect(validateExtraction(raw, { kind: 'image' })[0]!.status).toBe('read_from_image_unverified');
  });
  it('rejects unknown field names, extra keys, non-JSON and bad airports are invalid', () => {
    expect(() => parseExtraction('{"fields":[{"name":"verdict","value":"x","quote":"x"}]}', 'order_not_delivered')).toThrow(ExtractionSchemaError);
    expect(() => parseExtraction('{"fields":[],"verdict":"win"}', 'order_not_delivered')).toThrow(ExtractionSchemaError);
    expect(() => parseExtraction('echo of input', 'order_not_delivered')).toThrow(ExtractionSchemaError);
    const raw = parseExtraction('{"fields":[{"name":"origin_iata","value":"ZZZ","quote":"ZZZ"}]}', 'flight_disruption');
    expect(validateExtraction(raw, { kind: 'text', text: 'ZZZ' })[0]!.status).toBe('invalid');
  });
});
