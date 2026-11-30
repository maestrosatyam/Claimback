import { describe, it, expect } from 'vitest';
import { detectKinds, suggestJurisdiction } from '../src/claims/detect';
import { emlToText, splitMbox, decodeQuotedPrintable } from '../src/claims/files';
import { icsFor, mailtoFor } from '../src/claims/ics';
import { regexExtract, parseDelayMinutes } from '../src/claims/regex';
import { looksNonEnglish } from '../src/claims/detect';

describe('kind detection (deterministic, offline)', () => {
  it('ranks the obvious kind first', () => {
    expect(detectKinds('Flight update\nFlight MAD to ATH, scheduled 12 Nov 2026.\nYour arrival at ATH was 250 minutes later than planned.')[0]!.kind).toBe('flight_disruption');
    expect(detectKinds('Your order is confirmed. Estimated delivery: 6 Nov 2026. It still has not arrived.')[0]!.kind).toBe('order_not_delivered');
    expect(detectKinds('Card statement: I do not recognise this charge of $24.99, I did not authorise it')[0]!.kind).toBe('unauthorised_charge');
    expect(detectKinds('The kettle I bought is faulty and stopped working')[0]!.kind).toBe('faulty_goods');
    expect(detectKinds('hello world')).toEqual([]);
  });
});
describe('jurisdiction suggestion never claims certainty', () => {
  it('airports, currency, locale', () => {
    expect(suggestJurisdiction('Flight LHR to AMS')).toMatchObject({ jurisdiction: 'UK', certain: false });
    expect(suggestJurisdiction('Flight MAD to ATH')).toMatchObject({ jurisdiction: 'EU' });
    expect(suggestJurisdiction('Total £20')).toMatchObject({ jurisdiction: 'UK' });
    expect(suggestJurisdiction('nothing here', 'en-US')).toMatchObject({ jurisdiction: 'US', why: 'your browser region' });
    expect(suggestJurisdiction('nothing here', 'zz').jurisdiction).toBeNull();
  });
});
describe('file parsing', () => {
  it('eml with quoted-printable, mbox split', () => {
    const eml = 'From: ' + ['a', 'x.invalid'].join('@') + '\nSubject: Order shipped\nDate: Mon, 2 Nov 2026 10:00:00 +0000\nContent-Type: text/plain\nContent-Transfer-Encoding: quoted-printable\n\nTotal =E2=82=AC24.99 est. delivery 9 Nov 2026=\n and more';
    const t = emlToText(eml); expect(t).toContain('Subject: Order shipped'); expect(t).toContain('9 Nov 2026 and more');
    expect(decodeQuotedPrintable('a=3Db')).toBe('a=b');
    expect(splitMbox('From a Mon\nhello\nFrom b Tue\nworld')).toEqual(['hello', 'world']);
  });
});
describe('calendar + mail outputs', () => {
  it('ics has CRLF, VALARM, escapes, skips invalid dates; mailto has no recipient', () => {
    const s = icsFor([{ date: '2026-12-14', title: 'Dispute, deadline', note: 'Line1\nLine2' }, { date: 'bad', title: 'x', note: '' }], new Date('2026-11-26T10:00:00Z'));
    expect(s).toContain('DTSTART;VALUE=DATE:20261214'); expect(s).toContain('DTEND;VALUE=DATE:20261215'); expect(s).toContain('SUMMARY:Dispute\\, deadline'); expect(s).toContain('TRIGGER:-P1D'); expect((s.match(/BEGIN:VEVENT/g) ?? []).length).toBe(1); expect(s).toContain('\r\n');
    expect(mailtoFor('S', 'B')).toBe('mailto:?subject=S&body=B');
  });
  it('regex prefill normalises amounts like £1,800.00 and 58,50', () => {
    const a = (t: string) => regexExtract('package_holiday', t).find((x) => x.name === 'amount')?.value;
    expect(a('Total paid: £1,800.00')).toBe('1800.00'); expect(a('Total EUR 58,50')).toBe('58.50'); expect(a('Paid $14.99')).toBe('14.99');
  });
  it('regex prefill finds dates and airports offline', () => {
    const f = regexExtract('flight_disruption', 'Flight MAD to ATH, scheduled 12 Nov 2026. Your arrival at ATH was 250 minutes later than planned.');
    expect(Object.fromEntries(f.map((x) => [x.name, x.value]))).toMatchObject({ origin_iata: 'MAD', destination_iata: 'ATH', flight_date: '2026-11-12', delay_minutes: '250' });
  });
});

describe('duration parsing and language hint', () => {
  it('parses hours/minutes in many phrasings', () => {
    const m = (t: string) => parseDelayMinutes(t)?.value;
    expect(m('arrived 250 minutes later than planned')).toBe('250'); expect(m('landed 5 hours late')).toBe('300'); expect(m('about 3 h 20 min after the scheduled time')).toBe('200'); expect(m('three hours and ten minutes late')).toBe('190'); expect(m('1.5 hours late')).toBe('90'); expect(m('no delay information')).toBeUndefined();
  });
  it('flags clearly non-English text only', () => {
    expect(looksNonEnglish('Ihr Flug LH123 von Frankfurt nach Lissabon wurde leider annulliert. Wir bitten um Entschuldigung für die Unannehmlichkeiten und erstatten den Preis.')).toBe(true);
    expect(looksNonEnglish('Your flight from Frankfurt to Lisbon has been cancelled and we will refund the price to your card as soon as possible.')).toBe(false);
    expect(looksNonEnglish('Hola')).toBe(false);
  });
});
