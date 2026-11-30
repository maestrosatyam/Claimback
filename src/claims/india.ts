import type { ClaimAssessment, Basis } from './types';
import { addDays, addYears, diffDays, fmt, parseDay } from './dates';

const VER = '2026-11-26 (sources: docs/SOURCES.md)';
const blank = (kind: ClaimAssessment['kind']): ClaimAssessment => ({ kind, jurisdiction: 'IN', state: 'needs_more_information', estimate: null, facts: [], reasons: [], missing: [], deadlines: [], evidenceToGather: [], rulesVersion: VER });
const LAKH = 100_000, CRORE = 10_000_000;

/** Consumer Protection (Jurisdiction of the District, State and National Commissions) Rules, 2021: by consideration PAID. */
export function forumFor(consideration: number): 'District' | 'State' | 'National' { return consideration <= 50 * LAKH ? 'District' : consideration <= 2 * CRORE ? 'State' : 'National'; }

/** Fee table (G.S.R. 606(E), 17 Aug 2023), by consideration paid. */
export function filingFee(c: number): number {
  const bands: [number, number][] = [[5 * LAKH, 0], [10 * LAKH, 200], [20 * LAKH, 400], [50 * LAKH, 1000], [1 * CRORE, 2000], [2 * CRORE, 2500], [4 * CRORE, 3000], [6 * CRORE, 4000], [8 * CRORE, 5000], [10 * CRORE, 6000]];
  for (const [max, fee] of bands) if (c <= max) return fee;
  return 7500;
}

/* ---------------- Consumer Protection Act 2019: which commission, fee, limitation, how to file ---------------- */
export interface ForumFacts { consideration: number | null; causeDate: string; today: string; issue: 'defect' | 'deficiency' | 'unfair_practice' | ''; triedSeller: boolean | null; commercialPurpose: boolean | null }

export function assessForum(f: ForumFacts): ClaimAssessment {
  const a = blank('consumer_forum'); const r: Basis[] = a.reasons; const cause = parseDay(f.causeDate), today = parseDay(f.today);
  if (f.consideration === null) a.missing.push('How much did you pay (₹) for the goods or service?');
  if (!cause) a.missing.push('Date the problem arose (the “cause of action”) — use the date picker');
  if (!f.issue) a.missing.push('Is it a defective product, poor service, or an unfair trade practice?');
  if (a.missing.length) return a;
  if (f.commercialPurpose === true) { a.state = 'does_not_appear_to_qualify'; r.push({ ruleId: 'IN_CPA_CONSUMER_DEFINITION', text: 'The Act’s “consumer” excludes goods bought for resale or a commercial purpose (goods used only to earn your own livelihood by self-employment are not treated as commercial).' }); return a; }
  const c = f.consideration!; const forum = forumFor(c); const fee = filingFee(c); const limit = addYears(cause!, 2);
  a.facts = [{ label: 'Amount paid (consideration)', value: `₹${c.toLocaleString('en-IN')}` }, { label: 'Commission', value: `${forum} Commission` }, { label: 'Filing fee', value: fee === 0 ? 'Nil' : `₹${fee}` }];
  a.deadlines.push({ label: 'File within two years of the cause of action', date: fmt(limit), note: 'The Commission can still admit a late complaint if you show sufficient cause, but it must record its reasons.' });
  const late = today ? today > limit : false;
  a.state = late ? 'does_not_appear_to_qualify' : 'may_qualify';
  if (late) r.push({ ruleId: 'IN_CPA_LIMITATION', text: `The two-year period from ${f.causeDate} ended on ${fmt(limit)}. A late complaint can only be entertained if you show sufficient cause for the delay.` });
  r.push({ ruleId: 'IN_CPA_THREE_TIER_PECUNIARY', text: `Which Commission depends on the value of what you PAID (not what you claim): up to ₹50 lakh District, above that up to ₹2 crore State, above ₹2 crore National. You paid ₹${c.toLocaleString('en-IN')}, so: ${forum} Commission.` });
  r.push({ ruleId: 'IN_CPA_TERRITORIAL', text: 'You can file in the District Commission where you live or personally work for gain, not only where the seller is.' });
  r.push({ ruleId: 'IN_CPA_FEE_SCHEDULE', text: `Filing fee for this value: ${fee === 0 ? 'nil (up to ₹5 lakh)' : '₹' + fee}.` });
  r.push({ ruleId: 'IN_EJAGRITI_PORTAL', text: 'You can file online on the e-Jagriti portal (register, create your profile, file the complaint, pay any fee). It brings together the older e-Daakhil and other systems.' });
  r.push({ ruleId: 'IN_LEGAL_NOTICE_NOT_MANDATORY', text: 'We saw no rule in the Act or fee/jurisdiction rules requiring a legal notice before filing. A written demand to the seller is still useful proof that you asked first, and the National Consumer Helpline (1915) offers a free pre-litigation route.' });
  r.push({ ruleId: 'IN_CPA_RELIEFS', text: 'If you prove your case the Commission can order a refund or replacement, repair, compensation and costs. The price you paid is the firm part; interest and compensation are discretionary and cannot be predicted.' });
  r.push({ ruleId: 'IN_CPA_DEFECT_DEFICIENCY_UTP', text: f.issue === 'defect' ? 'A “defect” is a fault in quality, quantity, standard or purity compared with the law, the contract, or what the seller claimed.' : f.issue === 'deficiency' ? 'A “deficiency” is a shortcoming in how a service is performed compared with the law or the contract; it includes negligence and deliberately withholding relevant information.' : 'Unfair trade practices include misleading claims, refusing to take back defective goods or refund within the period on the bill (or 30 days if none), and not issuing a bill.' });
  r.push({ ruleId: 'IN_CPA_AFTER_FILING', text: 'After filing: the Commission ordinarily decides admission within 21 days; the seller then gets 30 days (plus up to 15) to file its written version; hearings are mainly on affidavits and documents; mediation is voluntary and both sides must consent. Track the case on e-Jagriti.' });
  a.estimate = { amount: c, currency: 'INR', note: 'The price paid — the part a Commission can most readily order refunded if you prove your case. Interest, compensation and costs are discretionary; no amount is predicted.' };
  a.evidenceToGather = ['Proof of payment (invoice, receipt, bank/UPI/card statement)', 'Contract, terms, booking, advert or screenshot of the promise', 'Proof of the defect or deficiency (photos, job cards, emails, chats)', 'Your written complaints to the seller and their replies', 'Proof of where you live or work (for the filing location)', 'Seller’s full legal name and address (for notice)', 'ID proof'];
  void diffDays; void addDays;
  return a;
}

/* ---------------- DGCA CAR Section 3 Series M Part IV: denied boarding, cancellation, delay ---------------- */
export interface FlightINFacts { disruption: 'delay' | 'cancellation' | 'denied_boarding'; fareWithFuel: number | null; noticeDays: number | null; blockTime: 'upto1' | '1to2' | 'over2' | ''; alternateWithin24h: boolean | null; alternateAccepted: boolean | null; alternateWithin1h: boolean | null; delayMinutes: number | null; extraordinaryCited: boolean | 'unknown' }

export function assessFlightIN(f: FlightINFacts): ClaimAssessment {
  const a = blank('flight_disruption'); const r = a.reasons; const id = (s: string) => 'IN_DGCA_CAR_M4_' + s;
  a.evidenceToGather = ['E-ticket with fare breakup (basic fare + fuel charge)', 'PNR and boarding pass', 'The airline’s SMS/email about the cancellation or delay with its timestamp', 'Receipts for meals/hotel/rebooking if the airline did not provide them', 'Your written complaint to the airline and any AirSewa ticket number'];
  if (f.disruption === 'denied_boarding') {
    if (f.fareWithFuel === null) a.missing.push('Basic fare plus fuel charge for the one-way ticket (₹)');
    if (f.alternateWithin1h === null) a.missing.push('Did the airline arrange an alternate flight leaving within 1 hour of your original one?');
    if (f.alternateWithin1h === false && f.alternateWithin24h === null) a.missing.push('Did the alternate flight leave within 24 hours of your original departure?');
    if (a.missing.length) return a;
    if (f.alternateWithin1h) { a.state = 'does_not_appear_to_qualify'; r.push({ ruleId: id('DENIED_BOARDING'), text: 'No compensation is due if an alternate flight is arranged to depart within 1 hour of the original.' }); return a; }
    const base = f.fareWithFuel!; const within = f.alternateWithin24h === true;
    const amt = within ? Math.min(2 * base, 10000) : Math.min(4 * base, 20000);
    a.state = 'may_qualify'; a.estimate = { amount: amt, currency: 'INR', note: within ? '200% of the one-way basic fare plus fuel charge, up to ₹10,000 (alternate flight within 24 hours).' : '400% of the one-way basic fare plus fuel charge, up to ₹20,000 (alternate flight later than 24 hours, or you chose not to take it — then the full ticket value is refunded as well).' };
    r.push({ ruleId: id('DENIED_BOARDING'), text: 'DGCA’s rules on involuntary denied boarding set these amounts. For connecting flights the first airline compensates if you reach your final destination at least three hours late.' });
    return a;
  }
  if (f.disruption === 'cancellation') {
    if (f.noticeDays === null) a.missing.push('How many days before departure were you told about the cancellation?');
    if (f.noticeDays !== null && f.noticeDays < 14) { if (!f.blockTime) a.missing.push('Scheduled flight time (block time): up to 1 hour, 1–2 hours, or over 2 hours?'); if (f.fareWithFuel === null) a.missing.push('Basic fare plus fuel charge (₹)'); if (f.alternateAccepted === null) a.missing.push('Was an alternate flight offered that was acceptable to you?'); }
    if (a.missing.length) return a;
    if ((f.noticeDays ?? 0) >= 14) { a.state = 'does_not_appear_to_qualify'; r.push({ ruleId: id('CANCELLATION'), text: 'If you were told at least two weeks ahead, the airline only has to offer an alternate flight or a refund — no cash compensation.' }); return a; }
    r.push({ ruleId: id('CANCELLATION'), text: 'If you were told less than two weeks before departure, you are entitled to an alternate flight acceptable to you, or compensation in addition to a full refund. No compensation is due if you gave no contact details at booking or if the airline shows extraordinary circumstances (weather, strikes, ATC, security, etc.).' });
    if (f.alternateAccepted === true) { a.state = 'does_not_appear_to_qualify'; r.push({ ruleId: id('CANCELLATION'), text: 'You accepted an acceptable alternate flight, so cash compensation is not due on top.' }); return a; }
    const cap = { upto1: 5000, '1to2': 7500, over2: 10000 }[f.blockTime as 'upto1']; const amt = Math.min(cap, f.fareWithFuel!);
    a.state = 'may_qualify'; a.estimate = { amount: amt, currency: 'INR', note: `₹${cap.toLocaleString('en-IN')} for this flight time, or the basic fare plus fuel charge if that is less — plus a full refund of the ticket.` };
    return a;
  }
  if (f.delayMinutes === null) { a.missing.push('How many hours late did the flight leave?'); return a; }
  const h = f.delayMinutes / 60;
  r.push({ ruleId: id('DELAY'), text: 'For delays DGCA sets care rather than cash: meals and refreshments after 2, 3 or 4 hours depending on flight length; if a domestic flight is delayed more than 6 hours you can take an alternate flight within 6 hours or a full refund; hotel if delayed over 24 hours (or over 6 hours for flights scheduled between 8 pm and 3 am). There is no cash compensation for delay in this rule.' });
  a.state = h > 6 ? 'may_qualify' : 'does_not_appear_to_qualify';
  a.deadlines.push({ label: 'Refund on cancellation', date: null, note: 'Card payments are refunded within 7 days; agent/portal bookings can take up to 21 working days (older text) — a 2026 revision reported 14 working days; check dgca.gov.in.' });
  return a;
}

/* ---------------- RBI: unauthorised electronic transactions and failed transactions ---------------- */
export interface BankINFacts { problem: 'unauthorised' | 'failed' | ''; workingDaysToReport: number | null; accountType: 'bsbd' | 'other_savings' | 'current_large' | ''; sharedCredentials: boolean | null; txnType: 'upi_transfer' | 'imps' | 'upi_merchant' | 'atm' | 'pos' | ''; txnDate: string; resolvedDate: string; today: string }

export function assessBankIN(f: BankINFacts): ClaimAssessment {
  const a = blank('unauthorised_charge'); const r = a.reasons; const today = parseDay(f.today);
  if (!f.problem) { a.missing.push('Was money taken without your permission, or did a payment fail while your account was debited?'); return a; }
  a.evidenceToGather = ['Bank/UPI statement showing the debit with its reference number and time', 'Screenshots of SMS/app alerts', 'Date and time you told the bank (call log, email, complaint number)', 'The bank’s written reply, or the lack of one'];
  if (f.problem === 'unauthorised') {
    if (f.workingDaysToReport === null) a.missing.push('How many working days after the transaction did you tell your bank?');
    if (f.workingDaysToReport !== null && f.workingDaysToReport > 3 && f.workingDaysToReport <= 7 && !f.accountType) a.missing.push('What type of account is it? (basic savings / other savings, wallet, small business / large current or credit card)');
    if (f.sharedCredentials === null) a.missing.push('Did you share your OTP, PIN or password with anyone?');
    if (a.missing.length) return a;
    const d = f.workingDaysToReport!;
    r.push({ ruleId: 'IN_RBI_UNAUTH_LIABILITY_CURRENT', text: 'RBI’s rules for unauthorised electronic transactions (in force until 31 December 2026; amended rules apply from 1 January 2027): your liability is zero if the bank was at fault, or if a third party breach is reported within 3 working days. The bank must credit the amount back (a provisional credit) within 10 working days of your report and resolve it within 90 days.' });
    if (f.sharedCredentials) r.push({ ruleId: 'IN_RBI_UNAUTH_LIABILITY_CURRENT', text: 'You say you shared your credentials. The zero-liability protection is for breaches you did not cause, so the bank may dispute it; this tool cannot decide that. Say exactly what happened, and report it immediately.' });
    if (d <= 3) { a.state = 'may_qualify'; a.estimate = { kind: 'max_liability', amount: 0, currency: 'INR', note: 'Zero liability for a third-party breach reported within 3 working days — the bank should return the whole amount.' }; r.push({ ruleId: 'IN_RBI_UNAUTH_LIABILITY_CURRENT', text: 'You reported within 3 working days, so for a third-party breach your liability should be zero.' }); }
    else if (d <= 7) { const cap = f.accountType === 'bsbd' ? 5000 : f.accountType === 'other_savings' ? 10000 : 25000; a.state = 'may_qualify'; a.estimate = { kind: 'max_liability', amount: cap, currency: 'INR', note: 'The MOST you could be asked to bear (the lower of the transaction value and this cap) when reporting in 4–7 working days. The bank should return the rest.' }; r.push({ ruleId: 'IN_RBI_UNAUTH_LIABILITY_CURRENT', text: `Reported in 4–7 working days: your liability is capped at ₹${cap.toLocaleString('en-IN')} for your account type (₹5,000 basic savings; ₹10,000 other savings, wallets, small business and smaller credit cards; ₹25,000 other current accounts and larger credit cards) or the transaction value, if lower.` }); }
    else { a.state = 'depends_on_policy'; r.push({ ruleId: 'IN_RBI_UNAUTH_LIABILITY_CURRENT', text: 'After 7 working days the bank’s board-approved policy decides your liability. Report it in writing anyway and ask for the policy.' }); }
    r.push({ ruleId: 'IN_RBI_OMBUDSMAN', text: 'If the bank does not resolve it: complain to the bank in writing, wait 30 days, then approach the RBI Ombudsman at cms.rbi.org.in within 90 days (RB-IOS 2026).' });
    return a;
  }
  // failed transaction: RBI TAT circular of 20 Sept 2019
  const tat: Record<string, number> = { upi_transfer: 1, imps: 1, upi_merchant: 5, atm: 5, pos: 5 };
  if (!f.txnType) a.missing.push('What kind of payment was it? (UPI transfer, IMPS, UPI merchant payment, ATM, or card at a shop)');
  if (!parseDay(f.txnDate)) a.missing.push('Date of the transaction (use the date picker)');
  if (a.missing.length) return a;
  const t = parseDay(f.txnDate)!; const due = addDays(t, tat[f.txnType]!); const end = parseDay(f.resolvedDate) ?? today; const late = end ? Math.max(0, diffDays(due, end)) : 0;
  a.facts = [{ label: 'Money should be back by', value: fmt(due) }];
  a.deadlines.push({ label: `Automatic reversal due (T+${tat[f.txnType]})`, date: fmt(due), note: 'T is the date of the transaction.' });
  r.push({ ruleId: 'IN_RBI_FAILED_TXN_TAT', text: `RBI’s timelines for failed transactions: UPI transfer and IMPS debited but not credited — reversal by T+1; UPI merchant payment, ATM cash not dispensed and card-at-shop — T+5. Beyond that the bank must pay ₹100 per day of delay automatically, without waiting for you to claim.` });
  if (late > 0) { a.state = 'may_qualify'; a.estimate = { amount: late * 100, currency: 'INR', note: `₹100 × ${late} day(s) of delay so far (to ${f.resolvedDate || f.today}); grows by ₹100 each further day until the money is returned. The circular uses calendar days; later RBI/NPCI changes were not verified.` }; }
  else { a.state = 'does_not_appear_to_qualify'; r.push({ ruleId: 'IN_RBI_FAILED_TXN_TAT', text: 'The reversal deadline has not passed yet (or it was refunded on time).' }); }
  r.push({ ruleId: 'IN_RBI_OMBUDSMAN', text: 'If the bank does not fix it: complain to the bank in writing, wait 30 days, then approach the RBI Ombudsman at cms.rbi.org.in within 90 days.' });
  return a;
}

/* ---------------- Goods and orders in India: what the Act and E-Commerce Rules give you ---------------- */
export function indiaOrderReasons(kind: 'order_not_delivered' | 'faulty_goods', a: ClaimAssessment): void {
  const r = a.reasons;
  r.push({ ruleId: 'IN_CPA_DEFECT_DEFICIENCY_UTP', text: kind === 'faulty_goods' ? 'Selling a defective product, or refusing to take back defective goods and refund within the period on the bill (or 30 days if none), is covered by the Consumer Protection Act 2019 as a defect / unfair trade practice.' : 'Failing to deliver what you paid for can be a “deficiency in service” under the Consumer Protection Act 2019; refusing a refund beyond the period on the bill (or 30 days if none) is an unfair trade practice.' });
  r.push({ ruleId: 'IN_ECOM_GRIEVANCE_48H_1M', text: 'If you bought from an e-commerce platform, its grievance officer must acknowledge your complaint within 48 hours and resolve it within one month. Use that first, and keep the ticket number.' });
  r.push({ ruleId: 'IN_NCH_HELPLINE', text: 'You can also lodge it with the National Consumer Helpline (1915 / 1800-11-4000), which forwards it to the company; and, if still unresolved, file a complaint with the Consumer Commission within two years.' });
  a.evidenceToGather.push('Your complaint to the seller / platform grievance officer and its ticket number');
}

/* ---------------- Railways: refund rules ---------------- */
export function assessRailIN(f: { delayMinutes: number | null; price: number | null; tdrBeforeDeparture: boolean | null }): ClaimAssessment {
  const a = blank('rail_delay'); const r = a.reasons;
  if (f.delayMinutes === null) a.missing.push('How many minutes late was the train at your boarding station?');
  if (f.price === null) a.missing.push('Ticket price (₹)');
  if (a.missing.length) return a;
  a.evidenceToGather = ['PNR and e-ticket', 'Proof of the train’s actual departure time (NTES screenshot or station/TTE certificate)', 'TDR acknowledgement number and the time you filed it', 'Bank/UPI debit and refund entries'];
  r.push({ ruleId: 'IN_RAIL_REFUND_DELAY_CANCEL', text: 'Indian Railways rules (IRCTC pages dated 2015 and 2019): if a train is cancelled, confirmed e-tickets are refunded automatically in full. If it is more than 3 hours late at your boarding station and you do not travel, you get the full fare — but only if you file the TDR online before the train actually departs. There is no compensation for delay itself in these pages.' });
  const dm = f.delayMinutes!;
  if (dm > 180) { if (f.tdrBeforeDeparture === null) { a.missing.push('Did you file a TDR online before the train actually left, and not travel?'); return a; } if (f.tdrBeforeDeparture) { a.state = 'may_qualify'; a.estimate = { amount: f.price!, currency: 'INR', note: 'Full fare refund (no cancellation charge) under the 3-hour delay rule. The Zonal Railway decides each TDR.' }; } else { a.state = 'does_not_appear_to_qualify'; r.push({ ruleId: 'IN_RAIL_REFUND_DELAY_CANCEL', text: 'A refund filed after the train’s actual departure is not admissible under these rules.' }); } }
  else { a.state = 'does_not_appear_to_qualify'; r.push({ ruleId: 'IN_RAIL_REFUND_DELAY_CANCEL', text: 'The full-refund rule needs a delay of more than 3 hours at the boarding station.' }); }
  return a;
}

export function assessOrderIN(f: { orderDate: string; promisedDate: string | null; today: string; delivered: boolean }): ClaimAssessment {
  const a = blank('order_not_delivered'); const o = parseDay(f.orderDate), p = f.promisedDate ? parseDay(f.promisedDate) : null, t = parseDay(f.today);
  if (!o) a.missing.push('Order date (use the date picker)');
  if (!p) a.missing.push('Delivery date the seller promised (India has no fixed default delivery period, so this date matters)');
  if (a.missing.length) return a;
  if (f.delivered) { a.state = 'does_not_appear_to_qualify'; a.reasons.push({ ruleId: 'IN_CPA_DEFECT_DEFICIENCY_UTP', text: 'You say it arrived, so a non-delivery complaint does not apply. For a faulty item use the faulty-goods option.' }); return a; }
  const late = t ? diffDays(p!, t) : 0;
  a.facts = [{ label: 'Order date', value: f.orderDate }, { label: 'Promised delivery date', value: f.promisedDate! }, { label: 'Days past that date', value: String(Math.max(0, late)) }];
  if (late <= 0) { a.state = 'does_not_appear_to_qualify'; a.reasons.push({ ruleId: 'IN_CPA_DEFECT_DEFICIENCY_UTP', text: 'The promised delivery date has not passed yet.' }); return a; }
  a.state = 'may_qualify'; a.evidenceToGather = ['Order confirmation with the promised date', 'Payment proof', 'Tracking page/messages']; a.deadlines.push({ label: 'Latest date to file a consumer complaint (two years from the cause of action)', date: fmt(addYears(p!, 2)), note: 'Counted from the promised delivery date as an approximation; see the consumer-forum option for the exact rule.' });
  indiaOrderReasons('order_not_delivered', a); return a;
}

export function assessFaultyIN(f: { deliveryDate: string; noticedDate: string; today: string; business: boolean }): ClaimAssessment {
  const a = blank('faulty_goods'); const d = parseDay(f.deliveryDate), n = parseDay(f.noticedDate);
  if (!d) a.missing.push('Delivery date (use the date picker)'); if (!n) a.missing.push('Date you noticed the problem (use the date picker)');
  if (a.missing.length) return a;
  if (!f.business) { a.state = 'does_not_appear_to_qualify'; a.reasons.push({ ruleId: 'IN_CPA_CONSUMER_DEFINITION', text: 'The Consumer Protection Act protects consumers who buy from a trader, not private sales.' }); return a; }
  a.state = 'may_qualify'; a.facts = [{ label: 'Delivered', value: f.deliveryDate }, { label: 'Problem noticed', value: f.noticedDate }];
  a.deadlines.push({ label: 'Latest date to file a consumer complaint (two years from the cause of action)', date: fmt(addYears(n!, 2)), note: 'Counted from the date you noticed the problem as an approximation.' });
  a.evidenceToGather = ['Invoice and payment proof', 'Warranty card/terms', 'Photos/video of the fault and dates', 'Your complaints to the seller or service centre and replies'];
  indiaOrderReasons('faulty_goods', a); return a;
}
