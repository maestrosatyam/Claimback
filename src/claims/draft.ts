import type { ClaimAssessment } from './types';

export type Tone = 'neutral' | 'firm';
export interface DraftContext { merchantOrAirline: string; amountText: string | null; extra: Record<string, string>; name?: string; contact?: string; ref?: string }
const P0 = { name: '[Your name]', ref: '[Booking or order reference]', addr: '[Your contact details]' };

/** Deterministic template. Works with no model and no network. Placeholders are never filled from the document. */
export function draftMessage(a: ClaimAssessment, c: DraftContext, tone: Tone): string {
  const P = { name: c.name || P0.name, ref: c.ref || P0.ref, addr: c.contact || P0.addr };
  const who = c.merchantOrAirline || '[Company name]';
  const firm = tone === 'firm';
  const close = firm ? 'Please reply in writing within 14 days. If I do not receive a satisfactory response I will consider the other routes open to me, such as the relevant complaints body or my card provider.' : 'Please let me know how you will deal with this. I look forward to your reply.';
  const head = `Subject: Claim — ${P.ref}\n\nDear ${who},\n\n`;
  const tail = `\n\n${close}\n\nKind regards,\n${P.name}\n${P.addr}`;
  const f = Object.fromEntries(a.facts.map((x) => [x.label, x.value]));
  const dl = a.deadlines.map((d) => d.date).filter(Boolean);
  switch (a.kind) {
    case 'flight_disruption':
      if (a.jurisdiction === 'US') return head + (f['Type'] ? `My ${f['Disruption'] ?? 'flight'} on ${f['Route'] ?? 'the route'} (${P.ref}) ` : '') + (a.reasons.some((x) => x.ruleId === 'AIR_US_DBC_250_5') && a.estimate ? `I was involuntarily denied boarding on an oversold flight. Under 14 CFR 250.5 I request denied-boarding compensation of ${a.estimate.amount} USD and the refund of any unused ancillary fees.` : `was cancelled or significantly changed and I do not accept the alternative or a voucher. Under 14 CFR Part 260 I request a full refund of the fare, taxes and ancillary fees to my original form of payment.`) + tail;
      return head + `I was a passenger on ${f['Route'] ?? 'the flight'} on ${c.extra.flightDate || '[date]'} (${P.ref}). The flight was ${f['Disruption'] === 'cancellation' ? 'cancelled' : f['Disruption'] === 'denied_boarding' ? 'one on which I was denied boarding' : 'delayed, and I arrived at my final destination ' + (c.extra.delay || '[delay]') + ' late'}.\n\nI am claiming the compensation provided for ${a.jurisdiction === 'UK' ? 'by UK Regulation 261' : 'by Regulation (EC) No 261/2004'}${a.estimate ? `, which for a flight of ${f['Great-circle distance'] ?? 'this distance'} I understand to be ${a.estimate.amount} ${a.estimate.currency}` : ''}. Please also confirm the care and reimbursement I am entitled to for my expenses.` + tail;
    case 'order_not_delivered':
      return head + `I ordered ${c.extra.item || '[item]'} on ${f['Order date'] || '[order date]'} (${P.ref})${c.amountText ? ` and paid ${c.amountText}` : ''}. It was due by ${a.facts[1]?.value || '[date]'} and has not arrived.\n\nPlease deliver it within 14 days. If you cannot, I will treat the contract as ended and ask for a full refund of everything I paid.` + tail;
    case 'faulty_goods':
      return head + `I bought ${c.extra.item || '[item]'} (${P.ref})${c.amountText ? ` for ${c.amountText}` : ''}, delivered on ${f['Delivered'] || '[date]'}. On ${f['Problem noticed'] || '[date]'} I found it is faulty: ${c.extra.fault || '[describe the fault]'}.\n\nUnder the consumer-rights rules that apply to this purchase, I ask you to ${a.jurisdiction === 'UK' && dl[0] && a.reasons[0]?.text.includes('reject') ? 'accept the return and refund me' : 'repair or replace it free of charge'}.` + tail;
    case 'withdrawal_14_day':
      return head + `I am writing to withdraw from my order ${P.ref}${c.amountText ? ` (${c.amountText})` : ''}, which I made ${a.jurisdiction === 'UK' ? 'online' : 'at a distance'} and received on ${a.facts[0]?.value || '[date]'}. Under the right to cancel distance purchases, please confirm the withdrawal, send return instructions, and refund the price and standard delivery cost.` + tail;
    case 'consumer_forum': {
      const forum = f['Commission'] || '[District] Commission'; const paid = f['Amount paid (consideration)'] ?? '₹[amount]';
      return `COMPLAINT OUTLINE — ${forum}, ${c.extra.place || '[place]'}\n(Prepared with Claimback as a plain outline, not a legal document. Check every line and the e-Jagriti requirements before filing.)\n\n1. Complainant: ${P.name}, ${P.addr}\n2. Opposite party: ${who}, [full legal name and address]\n3. Jurisdiction: pecuniary — consideration paid ${paid}, so the ${forum}; territorial — the complainant resides / personally works for gain at ${c.extra.place || '[place]'} (Consumer Protection Act 2019, s.34(2)(d)).\n4. Facts: ${c.extra.what || '[what happened, in date order]'}\n5. Cause of action: arose on ${c.extra.causeDate || '[date]'}; this complaint is within two years (s.69).\n6. Nature of complaint: [defect in goods / deficiency in service / unfair trade practice], as defined in s.2 of the Act.\n7. Prior efforts: I wrote to the opposite party on [date] and received [reply / no reply]. [National Consumer Helpline docket no., if any.]\n8. Reliefs sought (s.39): refund of ${paid}; interest at [rate] from [date]; compensation of ₹[amount] for [loss / harassment]; costs of the complaint.\n9. Documents attached: proof of payment; contract / terms / advert; evidence of the defect or deficiency; correspondence; ID and address proof.\n\nPlace: ${c.extra.place || '[place]'}      Date: [date]      Signature: ${P.name}`;
    }
    case 'general_complaint':
      return head + `I am writing about a problem with ${c.merchantOrAirline || 'my purchase'} (${P.ref})${c.extra.incidentDate ? ` on ${c.extra.incidentDate}` : ''}: ${c.extra.what || '[what went wrong]'}${c.amountText ? ` (amount involved: ${c.amountText})` : ''}.\n\nI would like ${c.extra.want || '[what you want]'}. Please reply in writing within 14 days. I have kept the evidence of what happened.` + tail;
    case 'package_holiday':
      return head + `I booked a package holiday (${P.ref})${c.amountText ? ` for ${c.amountText}` : ''}. ${a.reasons.some((x) => /organiser cancels/.test(x.text)) ? 'My holiday was cancelled by you' : 'There was a problem with my holiday'} on ${c.extra.eventDate || '[date]'}. Under the package travel rules please refund everything I paid in full, by the same payment method, without undue delay and within 14 days of the cancellation, and confirm any compensation due. I do not accept a credit note or voucher in place of a refund.` + tail;
    case 'subscription_charge':
      return `Subject: Refund request — ${P.ref}\n\nDear ${who},\n\nI am asking for a refund of the charge${c.amountText ? ` of ${c.amountText}` : ''} taken on ${c.extra.chargeDate || '[charge date]'}. ${c.extra.cancelledBefore === 'yes' ? `I had already cancelled my subscription${c.extra.cancelledOn ? ' on ' + c.extra.cancelledOn : ''} before this charge.` : 'I did not agree to this recurring charge.'} Please confirm the refund in writing. If it is not resolved I will ask my card provider to dispute the charge.` + tail;
    case 'rail_delay':
      return head + `I travelled on ${c.extra.journeyDate || '[date]'} (${P.ref}) and arrived at my destination ${c.extra.delay || '[delay]'} late. I am claiming delay compensation under ${a.jurisdiction === 'UK' ? 'your Delay Repay scheme / the National Rail Conditions of Travel' : 'Regulation (EU) 2021/782'}${a.estimate ? `, which I understand to be about ${a.estimate.amount} ${a.estimate.currency}` : ''}. Please pay it in money to my original payment method.` + tail;
    case 'baggage_problem':
      return head + `This is my written complaint about my ${c.extra.problem ? c.extra.problem + ' baggage' : 'baggage'} on the flight that arrived on ${c.extra.arrivalDate || '[arrival date]'} (${P.ref}). I reported it at the airport (${c.extra.reportNo ? 'report no. ' + c.extra.reportNo : 'a report was filed'}). Please confirm how you will deal with it and reimburse the documented cost of my losses${a.estimate ? `, including the bag fee of ${a.estimate.amount} ${a.estimate.currency}` : ''}. Receipts and proof of value are attached.` + tail;
    case 'unauthorised_charge':
      return `Subject: Billing error notice — ${P.ref}\n\nDear ${who},\n\nI am writing to dispute a charge${c.amountText ? ` of ${c.amountText}` : ''} first shown on my statement dated ${c.extra.statementDate || '[statement date]'}. ${c.extra.reason === 'wrong_amount' ? 'The amount charged is wrong.' : c.extra.reason === 'not_delivered' ? 'The goods or services I paid for were not delivered as agreed.' : 'I did not make or authorise this transaction.'}\n\nPlease acknowledge this notice in writing, investigate, and do not require payment of the disputed amount while you do. Account: ${P.ref}` + tail.replace(close, firm ? close : 'Please confirm receipt of this notice.');
  }
}

const NUM = /\d[\d.,:/-]*/g;
const BAD = /(https?:\/\/|www\.|[\w.+-]+@[\w-]+\.[\w.]+)/i;
/**
 * Polished wording must keep every number/date/placeholder from the template and add none; no URLs, emails, or new promises of outcome.
 * Cloud wording is cosmetic; code checks that it did not change facts.
 */
export function validatePolish(template: string, polished: string): { ok: true } | { ok: false; reason: string } {
  if (BAD.test(polished) && !BAD.test(template)) return { ok: false, reason: 'added a link or email address' };
  const clean = (xs: string[] | null) => (xs ?? []).map((x) => x.replace(/[.,:/-]+$/, ''));
  const a = new Set(clean(template.match(NUM))), b = clean(polished.match(NUM));
  for (const x of b) if (!a.has(x)) return { ok: false, reason: `added a number or date: ${x}` };
  for (const x of a) if (!polished.includes(x)) return { ok: false, reason: `dropped a number or date: ${x}` };
  for (const ph of template.match(/\[[^\]]+\]/g) ?? []) if (!polished.includes(ph)) return { ok: false, reason: `dropped placeholder ${ph}` };
  if (/\b(guarantee|legal action|sue|court)\b/i.test(polished) && !/\b(guarantee|legal action|sue|court)\b/i.test(template)) return { ok: false, reason: 'added a threat or guarantee' };
  // Legal terms in the template are pinned: a rewrite must not weaken them (e.g. 'compensation' -> 'payout').
  for (const term of ['compensation', 'refund', 'Regulation', 'Directive', '14 CFR', 'Consumer', 'Convention', 'withdraw', 'dispute', 'Delay Repay', 'Conditions of Travel']) if (new RegExp(term, 'i').test(template) && !new RegExp(term, 'i').test(polished)) return { ok: false, reason: `weakened the legal wording (dropped “${term}”)` };
  if (polished.length > template.length * 2 + 400) return { ok: false, reason: 'too long' };
  const sent = (t: string) => t.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter((x) => x.length > 25);
  const orig = new Set(sent(template)), now = sent(polished);
  if (now.length > 0 && now.filter((x) => orig.has(x)).length / now.length > 0.8) return { ok: false, reason: 'did not change the wording' };
  return { ok: true };
}


export interface Fill { name?: string; contact?: string; ref?: string; company?: string }
const PH: [keyof Fill, string][] = [['name', '[Your name]'], ['contact', '[Your contact details]'], ['ref', '[Booking or order reference]'], ['company', '[Company name]']];
/** Replaces the standard placeholders with the user's own details (done locally, after any cloud step). */
export function fillPlaceholders(text: string, v: Fill): string { let t = text; for (const [k, ph] of PH) if (v[k]) t = t.split(ph).join(v[k]!); return t; }
/** Reverse of fillPlaceholders: puts placeholders back before anything is sent anywhere, so personal details never leave the device. */
export function unfillPlaceholders(text: string, v: Fill): string { let t = text; for (const [k, ph] of PH) if (v[k] && v[k]!.length >= 2) t = t.split(v[k]!).join(ph); return t; }
