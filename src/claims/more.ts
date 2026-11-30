import type { ClaimAssessment, Basis } from './types';
import { addDays, addMonths, diffDays, fmt, nextWeekday, parseDay } from './dates';

const VER = '2026-11-26 (sources: docs/SOURCES.md)';
const blank = (kind: ClaimAssessment['kind'], j: ClaimAssessment['jurisdiction']): ClaimAssessment => ({ kind, jurisdiction: j, state: 'needs_more_information', estimate: null, facts: [], reasons: [], missing: [], deadlines: [], evidenceToGather: [], rulesVersion: VER });

/* ---------------- Package holidays: Directive 2015/2302 Arts 12-14, UK PTR 2018 regs 12-16 ---------------- */
export interface PackageFacts { jurisdiction: 'EU' | 'UK'; who: 'organiser' | 'me' | 'problem' | ''; eventDate: string; today: string; unavoidableAtDestination: boolean | null; refundReceived: boolean | null; amountPaid: number | null }

export function assessPackage(f: PackageFacts): ClaimAssessment {
  const a = blank('package_holiday', f.jurisdiction); const r: Basis[] = a.reasons; const ev = parseDay(f.eventDate), today = parseDay(f.today);
  if (!f.who) a.missing.push('Who cancelled — the holiday company, or you? (or was there a problem during the trip?)');
  if (!ev) a.missing.push('Date of the cancellation (or of the problem) — use the date picker');
  if (a.missing.length) return a;
  const id = f.jurisdiction === 'EU' ? 'PKG_EU_2015_2302' : 'PKG_UK_PTR_2018';
  a.evidenceToGather = ['Booking confirmation showing it was a package (e.g. flights + hotel sold together)', 'The cancellation notice and its date', 'Payment records and any refund received', "Messages with the organiser; ATOL/insolvency certificate if you have one"];
  if (f.who === 'organiser') {
    const due = addDays(ev!, 14);
    a.deadlines.push({ label: 'Refund due (without undue delay and no later than 14 days after the contract was terminated)', date: fmt(due), note: 'You can insist on cash rather than a credit note.' });
    if (f.refundReceived === true) { a.state = 'does_not_appear_to_qualify'; r.push({ ruleId: id, text: 'You say the refund has already been paid.' }); return a; }
    a.state = 'may_qualify';
    r.push({ ruleId: id, text: `If the organiser cancels, you are entitled to a full refund of everything paid, without undue delay and within 14 days of the termination.${today && today > due ? ' That date has passed, so the refund appears overdue.' : ''}` });
    r.push({ ruleId: id, text: 'The organiser may also owe compensation unless it cancelled because too few people booked and gave enough notice (20 days for trips over 6 days, 7 days for 2–6 days, 48 hours for shorter) or because of unavoidable and extraordinary circumstances.' });
    if (f.amountPaid !== null) a.estimate = { amount: f.amountPaid, currency: f.jurisdiction === 'UK' ? 'GBP' : 'EUR', note: 'The refund of what you paid — not extra compensation.' };
    return a;
  }
  if (f.who === 'me') {
    if (f.unavoidableAtDestination === null) { a.missing.push('Were there unavoidable and extraordinary circumstances at or near the destination (e.g. natural disaster, war, health emergency) that significantly affect the trip?'); return a; }
    if (f.unavoidableAtDestination) { a.state = 'may_qualify'; r.push({ ruleId: id, text: 'You can terminate without a termination fee and get a full refund (no extra compensation) if unavoidable and extraordinary circumstances at or near the destination significantly affect the package or the travel there. Refund within 14 days of termination.' }); a.deadlines.push({ label: 'Refund due', date: fmt(addDays(ev!, 14)), note: 'Counted from when the contract is terminated.' }); }
    else { a.state = 'does_not_appear_to_qualify'; r.push({ ruleId: id, text: 'Without such circumstances you can still cancel before the start, but the organiser may charge an appropriate and justifiable termination fee, which it must justify on request.' }); }
    return a;
  }
  a.state = 'may_qualify';
  r.push({ ruleId: id, text: 'If part of the package is not provided as agreed, you may be entitled to an appropriate price reduction for the period of non-conformity and to compensation for damage — unless the fault is yours, caused by an unforeseeable third party, or by unavoidable and extraordinary circumstances. Complain to the organiser in writing and keep evidence.' });
  return a;
}

/* ---------------- Subscriptions / free trials / unwanted renewals: what applies TODAY ---------------- */
export interface SubFacts { jurisdiction: 'EU' | 'UK' | 'US'; signedUpDate: string; chargedDate: string; today: string; cancelledBefore: boolean | null; onlineSignup: boolean | null; paidWith: 'credit_card' | 'debit_card' | 'other' | ''; trialConverted: boolean | null }

export function assessSubscription(f: SubFacts): ClaimAssessment {
  const a = blank('subscription_charge', f.jurisdiction); const r = a.reasons; const su = parseDay(f.signedUpDate), ch = parseDay(f.chargedDate), today = parseDay(f.today);
  if (!ch) a.missing.push('Date of the charge you want back — use the date picker');
  if (f.cancelledBefore === null) a.missing.push('Had you already cancelled before this charge?');
  if (a.missing.length) return a;
  a.evidenceToGather = ['Sign-up confirmation or screenshot showing what you agreed to and the price', 'Proof you cancelled (confirmation email/screenshot, date)', 'The statement line(s) for the charge', 'Your messages to the company'];
  a.facts = [{ label: 'Charge date', value: f.chargedDate }];
  if (f.jurisdiction === 'US') {
    a.state = 'may_qualify';
    r.push({ ruleId: 'SUB_US_ROSCA', text: 'Federal law (ROSCA) requires online sellers to clearly disclose all material terms before taking your billing details, get your express consent to the recurring charge, and give a simple way to stop it. There is currently no federal "click-to-cancel" rule in force (the 2024 rule was vacated; the FTC is reconsidering). State auto-renewal laws vary and are not checked here.' });
    r.push({ ruleId: 'SUB_US_FTC_CONSUMER_ADVICE', text: f.cancelledBefore ? 'If you cancelled and were charged anyway, ask the company to refund, keep the proof, and dispute it with your card issuer if it refuses.' : 'If you were charged without your consent, ask for a refund and dispute it with your card issuer if the company refuses.' });
    if (f.paidWith === 'credit_card' && ch) { const d = addDays(ch, 60); a.deadlines.push({ label: 'Written billing-error notice to a credit-card company (from the first statement showing the charge — use the statement date)', date: fmt(d), note: 'This date counts from the charge date as an approximation; the legal clock runs from the statement date. See the card-charge claim type.' }); }
    return a;
  }
  const id = f.jurisdiction === 'UK' ? 'WITHDRAW_UK_14D' : 'SUB_EU_WITHDRAWAL_14D';
  if (su && today) { const raw = addDays(su, 14); const last = f.jurisdiction === 'EU' ? nextWeekday(raw) : raw; a.deadlines.push({ label: '14-day right to withdraw from an online/distance sign-up', date: fmt(last), note: 'For services the 14 days run from the day the contract was made. Exceptions apply if you agreed to start the service immediately and lose the right when fully performed.' }); if (today <= last) { a.state = 'may_qualify'; r.push({ ruleId: id, text: `You signed up online, so you may still be inside the 14-day cooling-off period (until ${fmt(last)}). Withdraw in writing; the refund is due within 14 days.` }); } }
  if (f.jurisdiction === 'UK') r.push({ ruleId: 'SUB_UK_DMCCA_SUBSCRIPTIONS', text: 'The UK’s new subscription rules (reminder notices, cancel-any-time online, a cooling-off after a trial or renewal) are NOT law yet — draft regulations say they apply to contracts made on or after 1 January 2027 (the government has also said spring 2027). Today the general 14-day distance-selling right and your contract terms apply.' });
  else r.push({ ruleId: 'SUB_EU_WITHDRAWAL_BUTTON', text: 'EU traders selling online must offer an easy online “withdraw from contract here” function during the 14-day withdrawal period (applies in EU countries from 19 June 2026). That covers the 14-day right, not a right to cancel a running subscription later — check your contract’s notice period.' });
  if (a.state === 'needs_more_information') { a.state = f.cancelledBefore ? 'may_qualify' : 'does_not_appear_to_qualify'; r.push({ ruleId: id, text: f.cancelledBefore ? 'You say you cancelled before the charge. Ask the company in writing to refund it, with proof of cancellation, and use your card provider’s dispute process if it refuses.' : 'You are outside the 14-day period and have no general statutory right to a refund of a charge for a subscription you had not cancelled; check the contract terms, and ask the company anyway if it was an unwanted renewal or trial conversion.' }); }
  void diffDays; void addMonths;
  return a;
}

/* ---------------- Anything else: honest catch-all ---------------- */
export interface GeneralFacts { jurisdiction: 'EU' | 'UK' | 'US' | 'IN'; what: string; want: string; incidentDate: string; today: string; isEvent: boolean }

/** No verified rule is claimed. The value is a clear, factual message, an evidence list and the official help routes. */
export function assessGeneral(f: GeneralFacts): ClaimAssessment {
  const a = blank('general_complaint', f.jurisdiction); const r = a.reasons;
  if (!f.what.trim()) a.missing.push('In a sentence or two: what went wrong?');
  if (!f.want) a.missing.push('What do you want — a refund, a replacement, a repair, or something else?');
  if (a.missing.length) return a;
  a.state = 'outside_scope';
  a.evidenceToGather = ['Anything showing what you were promised (booking, order, advert, terms)', 'Proof of payment', 'Photos, screenshots or messages showing the problem and its date', 'A note of every contact with the company: date, who, what was said'];
  r.push({ ruleId: 'GENERAL_NO_RULE', text: 'We do not have verified rules for this kind of problem, so we will not guess at what you are owed. A clear, factual written request with your evidence often works, and the routes below are the official places to take it further.' });
  if (f.isEvent && f.jurisdiction === 'EU') r.push({ ruleId: 'EVENT_EU_NO_GENERAL_RULE', text: 'For cancelled events, EU consumer law does not set a general refund rule; it depends on national contract law and the organiser’s terms, and a term making you bear the cost of a ticket for a cancelled event could be unfair. A change-of-mind cancellation of a dated ticket generally has no EU-wide right.' });
  if (f.isEvent && f.jurisdiction === 'UK') r.push({ ruleId: 'EVENT_UK_CMA37_UNFAIR_TERMS', text: 'CMA guidance says a term making a prepayment entirely non-refundable whatever happens is more likely to be unfair, and that if the trader’s breach destroys the value of what you bought you are likely to be able to end the contract and normally get a swift, full refund. That is guidance, not a statutory deadline.' });
  return a;
}
