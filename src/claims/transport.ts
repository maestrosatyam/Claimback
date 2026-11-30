import type { ClaimAssessment, Basis } from './types';
import { lookupAirport } from './airports';
import { addDays, fmt, parseDay } from './dates';

const VER = '2026-11-26 (sources: docs/SOURCES.md)';
const blank = (kind: ClaimAssessment['kind'], j: ClaimAssessment['jurisdiction']): ClaimAssessment => ({ kind, jurisdiction: j, state: 'needs_more_information', estimate: null, facts: [], reasons: [], missing: [], deadlines: [], evidenceToGather: [], rulesVersion: VER });
const US_AREA = new Set(['US', 'PR', 'VI', 'GU', 'AS', 'MP']);

/* ---------------- US airlines: refunds (14 CFR 260) and oversales denied boarding (14 CFR 250.5) ---------------- */
export interface FlightUSFacts {
  origin: string; destination: string;
  disruption: 'delay' | 'cancellation' | 'denied_boarding';
  /** Minutes late arriving at the final destination (delay) or on the alternate flight (denied boarding); null = no alternate arranged (denied boarding). */
  arrivalDelayMinutes: number | null; noAlternateOffered: boolean;
  fare: number | null; oversold: boolean | null;
}

export function assessFlightUS(f: FlightUSFacts): ClaimAssessment {
  const a = blank('flight_disruption', 'US'); const r: Basis[] = a.reasons;
  const o = lookupAirport(f.origin), d = lookupAirport(f.destination);
  if (!o) a.missing.push(`Departure airport "${f.origin}" not recognised`); if (!d) a.missing.push(`Destination airport "${f.destination}" not recognised`);
  if (!o || !d) return a;
  if (!US_AREA.has(o.country) && !US_AREA.has(d.country)) { a.state = 'outside_scope'; r.push({ ruleId: 'AIR_US_REFUND_RULE', text: 'The US Department of Transportation rules checked here cover flights to, from or within the United States. This route does not touch the US.' }); return a; }
  const domestic = US_AREA.has(o.country) && US_AREA.has(d.country);
  a.facts = [{ label: 'Route', value: `${o.iata} → ${d.iata}` }, { label: 'Type', value: domestic ? 'domestic' : 'international' }];
  a.evidenceToGather = ['Ticket receipt and itinerary', 'Airline notification (email/text) with original and new times', 'Card statement line for the payment', 'Date you asked for the refund (starts the 7-business-day / 20-day clock)'];
  if (f.disruption === 'cancellation') {
    a.state = 'may_qualify';
    r.push({ ruleId: 'AIR_US_REFUND_RULE', text: 'If the airline cancelled your flight and you choose not to take the rebooking or a voucher, US rules require a full refund of the fare including taxes and ancillary fees — within 7 business days for card payments, 20 calendar days otherwise. A voucher can only replace the refund if you agree to it. There is no federal cash compensation for a cancellation beyond the refund.' });
    r.push({ ruleId: 'AIR_US_RENUMBER_PAUSE', text: 'The Department of Transportation is currently not enforcing the refund duty where a flight was merely renumbered and you were rebooked with no significant change or delay (pause stated to run to 7 July 2027).' });
    return a;
  }
  if (f.disruption === 'delay') {
    const limit = domestic ? 180 : 360; const m = f.arrivalDelayMinutes;
    if (m === null) { a.missing.push('How many minutes late did you arrive (or would you have arrived)?'); return a; }
    r.push({ ruleId: 'AIR_US_REFUND_RULE', text: `A delay counts as a "significant change" if the arrival is ${domestic ? '3' : '6'} hours or more later than scheduled (also: much earlier departure, different airport, more connections, or a class downgrade). You reported ${m} minutes.` });
    if (m >= limit) { a.state = 'may_qualify'; r.push({ ruleId: 'AIR_US_REFUND_RULE', text: 'If you choose not to fly the changed flight, you may be entitled to a full refund. US rules do not create cash compensation for a delay itself.' }); }
    else { a.state = 'does_not_appear_to_qualify'; r.push({ ruleId: 'AIR_US_REFUND_RULE', text: 'Below that threshold there is no federal refund right for the delay, and no federal cash compensation for delays.' }); }
    return a;
  }
  // denied boarding: 14 CFR 250.5 (oversold flights only)
  if (f.oversold === false) { a.state = 'does_not_appear_to_qualify'; r.push({ ruleId: 'AIR_US_DBC_250_5', text: 'The federal denied-boarding compensation rule applies when a flight is oversold. For other causes (for example a cancellation) the refund rules apply instead.' }); return a; }
  if (f.oversold === null) { a.missing.push('Did the airline say the flight was oversold?'); }
  if (f.fare === null) a.missing.push('One-way fare to your destination (needed to calculate 200% / 400%)');
  if (a.missing.length) return a;
  const [lo, hi] = domestic ? [120, 120] : [240, 240]; const fare = f.fare!;
  const late = f.noAlternateOffered ? Infinity : f.arrivalDelayMinutes ?? 0;
  let amount = 0; let band = '';
  if (late <= 60) band = 'alternate transport arriving within 1 hour of your planned arrival: no compensation';
  else if (late < lo) { amount = Math.min(2 * fare, 1075); band = `arrival 1 hour to under ${domestic ? '2' : '4'} hours late: 200% of the one-way fare, up to $1,075`; }
  else { amount = Math.min(4 * fare, 2150); band = `no alternate within ${domestic ? '2' : '4'} hours: 400% of the one-way fare, up to $2,150`; }
  void hi;
  r.push({ ruleId: 'AIR_US_DBC_250_5', text: `Involuntary denied boarding on an oversold flight — ${band}. Exceptions apply (for example you did not meet check-in or ticketing requirements, or a smaller aircraft was substituted for safety reasons). The airline should also refund unused ancillary fees; amounts are adjusted periodically (a 2026 adjustment was not verified).` });
  if (amount === 0) { a.state = 'does_not_appear_to_qualify'; return a; }
  a.state = 'may_qualify'; a.estimate = { amount, currency: 'USD', note: 'Estimate under 14 CFR 250.5 using the amounts we verified; the airline may owe it on the day, or within 24 hours.' };
  a.evidenceToGather = ['Boarding pass / check-in record and when you arrived at the gate', "The airline's written denied-boarding statement", 'Planned arrival time of the alternate flight', 'Fare paid'];
  return a;
}

/* ---------------- Rail delays: EU Reg 2021/782 Art 19; GB Conditions of Travel / Delay Repay ---------------- */
export interface RailFacts { jurisdiction: 'EU' | 'UK'; delayMinutes: number | null; price: number | null; ticket: 'single' | 'return_one_leg' | 'return_both' | 'season' | ''; journeyDate: string; today: string; knewBeforeBuying: boolean | null; refundTaken: boolean | null; currency: string }

export function assessRail(f: RailFacts): ClaimAssessment {
  const a = blank('rail_delay', f.jurisdiction); const r = a.reasons; const day = parseDay(f.journeyDate), today = parseDay(f.today);
  if (f.delayMinutes === null) a.missing.push('How many minutes late did you arrive at your final destination?');
  if (f.price === null && f.ticket !== 'season') a.missing.push('Price of the ticket');
  if (!f.ticket) a.missing.push('Single, return, or season ticket?');
  if (!day) a.missing.push('Journey date (use the date picker)');
  if (a.missing.length) return a;
  const m = f.delayMinutes!; const price = f.price ?? 0; const cur = f.currency || (f.jurisdiction === 'UK' ? 'GBP' : 'EUR');
  a.facts = [{ label: 'Delay on arrival', value: `${m} min` }];
  a.evidenceToGather = ['Ticket (keep it — the operator may ask for it) and proof of price', 'Scheduled vs actual arrival time at your destination (journey planner / app screenshot)', "Operator name and its claim form"];
  if (f.ticket === 'season') { a.state = 'outside_scope'; r.push({ ruleId: f.jurisdiction === 'EU' ? 'RAIL_EU_DELAY_COMP' : 'RAIL_UK_COC_MINIMUM', text: 'For season tickets the compensation follows the operator’s own arrangements, so we cannot estimate an amount. Ask the operator for its season-ticket compensation scheme.' }); return a; }
  if (f.refundTaken === true) { a.state = 'does_not_appear_to_qualify'; r.push({ ruleId: f.jurisdiction === 'EU' ? 'RAIL_EU_DELAY_COMP' : 'RAIL_UK_COC_MINIMUM', text: 'If you took a full refund of the ticket you cannot also claim delay compensation for it.' }); return a; }
  const base = f.ticket === 'single' ? price : f.ticket === 'return_one_leg' ? price / 2 : price; // return priced as one: half per leg (EU); GB return both legs delayed: the price paid
  if (f.jurisdiction === 'EU') {
    if (f.knewBeforeBuying === true) { a.state = 'does_not_appear_to_qualify'; r.push({ ruleId: 'RAIL_EU_EXEMPTIONS', text: 'No compensation is due if you were told about the delay before you bought the ticket.' }); return a; }
    if (m < 60) { a.state = 'does_not_appear_to_qualify'; r.push({ ruleId: 'RAIL_EU_DELAY_COMP', text: 'EU rail compensation starts at a delay of 60 minutes at your final destination.' }); return a; }
    const pct = m >= 120 ? 50 : 25; const amt = Math.round(base * pct) / 100;
    a.state = 'may_qualify'; a.estimate = { amount: amt, currency: cur as 'EUR', note: `${pct}% of the ticket price${f.ticket === 'return_one_leg' ? ' (half the return price per leg if legs are not priced separately)' : ''}. Some operators set a minimum payout of up to €4.` };
    r.push({ ruleId: 'RAIL_EU_DELAY_COMP', text: `EU rail passenger rights: 25% of the ticket price for a delay of 60–119 minutes, 50% for 120 minutes or more (you reported ${m}). Payment is due within one month of your request, in money if you ask.` });
    r.push({ ruleId: 'RAIL_EU_EXEMPTIONS', text: 'The operator can refuse if it proves the delay was caused by extraordinary circumstances outside railway operations (e.g. extreme weather), by you, or by a third party; strikes by its own staff do not count as an excuse. Some countries exempt domestic regional services — check the operator.' });
    a.deadlines.push({ label: 'Claim deadline', date: null, note: 'The EU regulation sets no deadline for this claim, but national or operator rules may — claim promptly.' });
    return a;
  }
  // UK
  if (m < 15) { a.state = 'does_not_appear_to_qualify'; r.push({ ruleId: 'RAIL_UK_DELAY_REPAY_TIERS', text: 'Delay Repay schemes start at 15 or 30 minutes depending on the operator.' }); return a; }
  const unit = f.ticket === 'return_one_leg' ? price / 2 : price;
  const pct = m >= 60 ? 50 : m >= 30 ? 50 : 25; // conservative: the legal minimum at 60+, the DfT Delay Repay tier below it
  const top = m >= 60 ? 100 : pct;
  a.state = 'may_qualify';
  a.estimate = { amount: Math.round(unit * pct) / 100, currency: 'GBP', note: m >= 60 ? `At least 50% of the price paid under the National Rail Conditions; many operators pay up to ${Math.round(unit * top) / 100} GBP (100% of a single fare) under Delay Repay. Your operator’s own scheme decides.` : m >= 30 ? 'Delay Repay tier for 30–59 minutes (50% of a single fare) on DfT-contracted operators; your operator’s own scheme decides.' : 'Only operators with a 15-minute Delay Repay scheme pay for a delay this short (25%).' };
  r.push({ ruleId: 'RAIL_UK_DELAY_REPAY_TIERS', text: 'Delay Repay on DfT-contracted operators: 25% of a single fare for 15–29 minutes (only some operators), 50% for 30–59, 100% for 60+, and 100% of a return fare for 2 hours or more — whatever the cause of the delay.' });
  r.push({ ruleId: 'RAIL_UK_COC_MINIMUM', text: 'The National Rail Conditions of Travel (from 1 April 2026) say a delay of 60 minutes or more earns at least 50% of the price paid, regardless of fault.' });
  if (day && today) { const dl = addDays(day, 28); a.deadlines.push({ label: 'Claim to the train company within 28 days of completing the journey (unless it extends this)', date: fmt(dl), note: today > dl ? 'This date has passed; ask the operator if it will still accept the claim. Your legal rights under the Consumer Rights Act are separate.' : 'Payment is due within 14 days of the claim being agreed.' }); if (today > dl) a.reasons.push({ ruleId: 'RAIL_UK_CLAIM_DEADLINE', text: 'The 28-day window appears to have passed — still ask; operators can extend it.' }); }
  return a;
}

/* ---------------- Baggage: Montreal Convention, US fee refund, EU/UK pages ---------------- */
export interface BagFacts { jurisdiction: 'EU' | 'UK' | 'US'; problem: 'delayed' | 'damaged' | 'lost' | ''; arrivalDate: string; receivedDate: string; today: string; hoursDelayed: number | null; international: boolean | null; feePaid: number | null; reportFiled: boolean | null }

export function assessBaggage(f: BagFacts): ClaimAssessment {
  const a = blank('baggage_problem', f.jurisdiction); const r = a.reasons; const arr = parseDay(f.arrivalDate), rec = parseDay(f.receivedDate), today = parseDay(f.today);
  if (!f.problem) a.missing.push('Was your bag delayed, damaged or lost?');
  if (!arr) a.missing.push('Date your flight arrived (use the date picker)');
  if (a.missing.length) return a;
  a.evidenceToGather = ['Property Irregularity / Mishandled Baggage Report number and baggage tag', 'Boarding pass and ticket', 'Receipts or proof of value for contents and for essentials you had to buy', 'Photos of any damage'];
  const base = f.jurisdiction === 'US' ? 'BAG_US_AIRLINE' : f.jurisdiction === 'UK' ? 'BAG_UK_CAA' : 'BAG_EU_YOUR_EUROPE';
  // Written complaint deadlines (Montreal Convention Art. 31; CAA and Your Europe repeat 7 / 21 days)
  if (f.problem === 'damaged' && rec) { const d = addDays(rec, 7); a.deadlines.push({ label: 'Written complaint to the airline for damaged baggage (7 days from receiving it)', date: fmt(d), note: 'Report it at the airport too and keep the report.' }); if (today && today > d) { a.state = 'does_not_appear_to_qualify'; r.push({ ruleId: 'BAG_MC99_NOTICE', text: 'The 7-day written-complaint period for damage appears to have passed; under the Convention no action lies against the airline after that except in cases of fraud. Ask anyway.' }); return a; } }
  if (f.problem === 'delayed' && rec) { const d = addDays(rec, 21); a.deadlines.push({ label: 'Written complaint to the airline for delayed baggage (21 days from receiving it)', date: fmt(d), note: 'Keep receipts for essentials you bought while waiting.' }); if (today && today > d) { a.state = 'does_not_appear_to_qualify'; r.push({ ruleId: 'BAG_MC99_NOTICE', text: 'The 21-day written-complaint period for delay appears to have passed.' }); return a; } }
  if (f.problem === 'lost') a.deadlines.push({ label: 'Lost baggage', date: arr ? fmt(addDays(arr, 21)) : null, note: 'A bag not delivered 21 days after it should have arrived can be treated as lost under the Convention; the CAA also says to claim in writing within 7 days for lost items.' });
  a.state = 'may_qualify';
  r.push({ ruleId: 'BAG_MC99_NOTICE', text: 'For international flights the Montreal Convention makes the airline liable for checked baggage that is lost, damaged or delayed, but you must complain in writing: within 7 days of receiving damaged baggage and within 21 days of receiving delayed baggage.' });
  r.push({ ruleId: 'BAG_MC99_LIMIT', text: 'Liability is limited per passenger — DOT currently states 1,519 Special Drawing Rights (about US$2,175) for international flights; Your Europe says about €1,300 and the UK CAA about £1,000. Proof of value and age of the items is expected; there is no "new for old".' });
  if (f.jurisdiction === 'US') {
    const dom = f.international === false;
    const limit = f.international === null ? null : dom ? 12 : 15;
    if (f.problem === 'delayed' || f.problem === 'lost') {
      if (f.hoursDelayed === null && f.problem === 'delayed') a.missing.push('How many hours after landing did you get the bag? (airline refund rules start at 12 hours domestic, 15 or 30 hours international)');
      if (f.international === null) a.missing.push('Was this a domestic US flight, or an international trip?');
      if (f.reportFiled === null) a.missing.push('Did you file a Mishandled Baggage Report with the airline?');
      if (a.missing.length) { a.state = 'needs_more_information'; return a; }
      const sig = f.problem === 'lost' || (f.hoursDelayed ?? 0) >= (limit ?? 12);
      if (sig && f.reportFiled && f.feePaid !== null) { a.estimate = { amount: f.feePaid, currency: 'USD', note: 'Refund of the checked-bag fee you paid (US rule 14 CFR 260.5), once the bag is lost or significantly delayed and you filed a Mishandled Baggage Report. Not compensation for contents.' }; r.push({ ruleId: 'AIR_US_BAG_FEE_REFUND', text: 'In the US a carrier must refund the checked-bag fee if the bag is lost or "significantly delayed" — 12 hours domestic, 15 hours international (30 hours on very long flights) — provided you filed a Mishandled Baggage Report.' }); }
      else if (sig && !f.reportFiled) r.push({ ruleId: 'AIR_US_BAG_FEE_REFUND', text: 'The bag-fee refund requires a Mishandled Baggage Report with the airline — file one now.' });
      else r.push({ ruleId: 'AIR_US_BAG_FEE_REFUND', text: 'Below the 12/15-hour thresholds there is no automatic bag-fee refund; you can still claim reasonable, verifiable expenses in writing.' });
    }
  } else r.push({ ruleId: base, text: f.jurisdiction === 'UK' ? 'UK CAA: report it at the airport and keep the Property Irregularity Report, then claim in writing within 7 days (lost, stolen or damaged) or 21 days from receiving a delayed bag.' : 'Your Europe: report it, then claim in writing to the airline within 7 days (damage) or 21 days after receiving a delayed bag. There is no standard EU form.' });
  return a;
}
