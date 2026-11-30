import type { ClaimAssessment, Jurisdiction } from './types';

export interface Route { label: string; url: string; note: string }
/** "If they say no": only routes named on official pages (docs/SOURCES.md). No phone numbers are printed (hours/numbers change; the linked page carries them). */
export function helpRoutes(j: Jurisdiction | null, a: ClaimAssessment | null): Route[] {
  const out: Route[] = [];
  if (j === 'UK') {
    out.push({ label: 'GOV.UK: who can help with a consumer problem (Citizens Advice, Advice Direct Scotland, Consumerline, ombudsmen, Trading Standards)', url: 'https://www.gov.uk/consumer-protection-rights', note: 'Free advice; also names the UK International Consumer Centre for problems with EU sellers.' });
    if (a?.kind === 'baggage_problem' || a?.kind === 'flight_disruption') out.push({ label: 'UK CAA: how the CAA can help with an airline complaint', url: 'https://www.caa.co.uk/air-passengers/travel-problems-and-rights/travel-complaints/how-the-caa-can-help/', note: 'If the airline has not replied within 8 weeks, or you are unhappy, the CAA page explains ADR and its own complaints scheme.' });
  } else if (j === 'EU') {
    out.push({ label: 'Your Europe: the European Consumer Centre in your country can help with cross-border problems', url: 'https://europa.eu/youreurope/citizens/consumers/shopping/returns/index_en.htm', note: 'Look for “Get help and advice” on that page. Many sellers belong to an alternative dispute resolution (ADR) body.' });
    if (a?.kind === 'flight_disruption' || a?.kind === 'rail_delay') out.push({ label: 'Your Europe: take it to the national enforcement body if the carrier does not reply within 2 months', url: a.kind === 'rail_delay' ? 'https://europa.eu/youreurope/citizens/travel/passenger-rights/rail/index_en.htm' : 'https://europa.eu/youreurope/citizens/travel/passenger-rights/air/index_en.htm', note: 'Courts and the European Small Claims procedure are the last step.' });
  } else if (j === 'US') {
    out.push({ label: 'FTC: where to report a problem and how to dispute a card charge', url: 'https://consumer.ftc.gov/articles/using-credit-cards-and-disputing-charges', note: 'Also report to your state attorney general (named on FTC pages).' });
    if (a?.kind === 'flight_disruption' || a?.kind === 'baggage_problem') out.push({ label: 'US DOT: airline consumer protection pages', url: 'https://www.transportation.gov/individuals/aviation-consumer-protection/refunds', note: 'The DOT page explains refunds and how to file a complaint about an airline.' });
  }
  return out;
}

export const NEXT_STEPS = [
  'Send the message in writing (email is fine) and keep a copy with the date.',
  'Give them a clear deadline — 14 days is common — and say what you want.',
  'If they refuse or ignore you, use the routes below. If you paid by card, ask your card provider about a dispute.',
];
