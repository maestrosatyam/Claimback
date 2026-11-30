import type { ClaimAssessment, Basis, Jurisdiction } from './types';
import { addDays, addMonths, addYears, diffDays, fmt, nextWeekday, parseDay } from './dates';

export const CONSUMER_RULES_VERSION = '2026-11-26 (sources: docs/SOURCES.md)';
const empty = (kind: ClaimAssessment['kind'], j: Jurisdiction | null): ClaimAssessment => ({ kind, jurisdiction: j, state: 'needs_more_information', estimate: null, facts: [], reasons: [], missing: [], deadlines: [], evidenceToGather: [], rulesVersion: CONSUMER_RULES_VERSION });
const bad = (a: ClaimAssessment, label: string) => { a.missing.push(`${label} (use YYYY-MM-DD)`); return a; };

/* ------------------------------ 2. Order not delivered ------------------------------ */
export interface OrderFacts { jurisdiction: Jurisdiction; orderDate: string; promisedDate: string | null; today: string; delivered: boolean; timeWasEssential: boolean; paidByCreditApplication?: boolean }

export function assessOrder(f: OrderFacts): ClaimAssessment {
  const a = empty('order_not_delivered', f.jurisdiction);
  const order = parseDay(f.orderDate), today = parseDay(f.today), promised = f.promisedDate ? parseDay(f.promisedDate) : null;
  if (!order) return bad(a, 'Order date'); if (!today) return bad(a, 'Today'); if (f.promisedDate && !promised) return bad(a, 'Promised delivery date');
  if (f.delivered) { a.state = 'does_not_appear_to_qualify'; a.reasons.push({ ruleId: 'ORDER_DELIVERED', text: 'You say the order arrived, so a non-delivery claim does not apply. If it is faulty or not as described, use that claim type.' }); return a; }
  const stdDays = f.jurisdiction === 'US' && f.paidByCreditApplication ? 50 : 30;
  const due = promised ?? addDays(order, stdDays);
  const late = diffDays(due, today);
  a.facts = [{ label: 'Order date', value: f.orderDate }, { label: promised ? 'Promised delivery date' : `Default delivery deadline (${stdDays} days)`, value: fmt(due) }, { label: 'Days past that date', value: String(Math.max(0, late)) }];
  const reasons: Basis[] = a.reasons;
  if (late <= 0) { a.state = 'does_not_appear_to_qualify'; reasons.push({ ruleId: 'ORDER_NOT_YET_LATE', text: `The delivery date (${fmt(due)}) has not passed yet.` }); return a; }
  a.state = 'may_qualify';
  if (f.jurisdiction === 'US') {
    reasons.push({ ruleId: 'DELIVERY_US_FTC_MITOR', text: `Under the FTC Mail, Internet, or Telephone Order Merchandise Rule (16 CFR 435), a seller that cannot ship on time must offer you the choice to agree to a delay or cancel for a prompt refund. If it has not shipped within 30 days after its original deadline (${fmt(addDays(due, 30))}) and you have not agreed to a delay, the order is treated as cancelled and you are owed a refund, normally within 7 working days.` });
    a.deadlines.push({ label: 'Order treated as cancelled if still unshipped (no consent to delay)', date: fmt(addDays(due, 30)), note: 'Rule excludes services, subscriptions after first shipment, seeds/plants, C.O.D. orders.' });
  } else {
    const base = f.jurisdiction === 'EU' ? 'DELIVERY_EU_CRD_ART18' : 'DELIVERY_UK_CRA_S28';
    if (f.timeWasEssential) reasons.push({ ruleId: base, text: 'You say delivery on time was essential (or you told the seller so). In that case you may be able to end the contract straight away and ask for all payments back.' });
    else reasons.push({ ruleId: base, text: 'You can set the seller an additional, reasonable period to deliver. If it still does not deliver, you may end the contract and ask for everything you paid back without undue delay.' });
    if (!promised) reasons.push({ ruleId: base, text: 'Unless another time was agreed, delivery should be without undue delay and within 30 days of the order.' });
  }
  a.evidenceToGather = ['Order confirmation (date, price, promised delivery)', 'Tracking page or carrier message', 'Your messages to the seller and any replies', 'Bank or card statement showing the payment'];
  if (f.jurisdiction === 'US') a.deadlines.push({ label: 'If you paid by credit card and want the issuer to fix a billing error', date: null, note: 'Written notice within 60 days of the first statement showing the charge (see the card-charge claim type).' });
  return a;
}

/* ------------------------------ 3. Faulty / not as described goods ------------------------------ */
export interface FaultyFacts { jurisdiction: Jurisdiction; deliveryDate: string; defectNoticedDate: string; today: string; boughtFromBusiness: boolean; secondHand: boolean; repairOrReplaceAlreadyFailed: boolean; arrivedDamaged?: boolean }

export function assessFaulty(f: FaultyFacts): ClaimAssessment {
  const a = empty('faulty_goods', f.jurisdiction);
  const del = parseDay(f.deliveryDate), noticed = parseDay(f.defectNoticedDate), today = parseDay(f.today);
  if (!del) return bad(a, 'Delivery date'); if (!noticed) return bad(a, 'Date you noticed the problem'); if (!today) return bad(a, 'Today');
  a.facts = [{ label: 'Delivered', value: f.deliveryDate }, { label: 'Problem noticed', value: f.defectNoticedDate }];
  if (!f.boughtFromBusiness) { a.state = 'does_not_appear_to_qualify'; a.reasons.push({ ruleId: 'FAULTY_BUSINESS_ONLY', text: 'These consumer protections generally cover goods bought from a business, not from a private individual.' }); return a; }
  if (f.jurisdiction === 'US') {
    a.state = 'outside_scope';
    a.reasons.push({ ruleId: 'FAULTY_US_NO_GENERAL_STATUTE', text: 'Federal law does not itself create a general repair/refund remedy for faulty goods. Your rights depend on the written warranty (if any), the store\'s policy and your state\'s law. If you paid by credit card, the card issuer may handle some disputes after you have tried to resolve it with the seller.' });
    a.evidenceToGather = ['Receipt and warranty terms', 'Photos or video of the fault', 'Your messages to the seller'];
    return a;
  }
  if (f.arrivedDamaged) a.reasons.push({ ruleId: f.jurisdiction === 'UK' ? 'GOODS_UK_CRA_S29_RISK' : 'GOODS_EU_ART20_RISK', text: f.jurisdiction === 'UK' ? 'Goods stay at the seller’s risk until they reach you (Consumer Rights Act s.29), so damage in the post or by the courier is normally the seller’s problem — not yours to chase with the courier — unless you chose and arranged the carrier yourself.' : 'The trader is responsible for damage from dispatch until you receive the goods (unless you chose a carrier the trader did not offer). Ask the seller, not the courier, for a replacement or refund.' });
  const sinceDelivery = diffDays(del, noticed);
  if (sinceDelivery < 0) return bad(a, 'Problem date is before delivery');
  if (f.jurisdiction === 'EU') {
    const twoYears = addYears(del, 2), oneYear = addYears(del, 1);
    a.deadlines.push({ label: 'End of the EU 2-year legal guarantee period (minimum)', date: fmt(twoYears), note: 'Some countries give longer. Some require you to tell the seller within at least 2 months of finding the defect.' });
    if (noticed > twoYears) { a.state = 'does_not_appear_to_qualify'; a.reasons.push({ ruleId: 'FAULTY_EU_LEGAL_GUARANTEE', text: 'The problem appeared more than 2 years after delivery, which is outside the EU-wide minimum guarantee. National law may still give you more.' }); return a; }
    if (f.secondHand) a.reasons.push({ ruleId: 'FAULTY_EU_LEGAL_GUARANTEE', text: 'For second-hand goods from a business, some countries allow a shorter agreed period, but not shorter than 1 year.' });
    a.state = 'may_qualify';
    a.reasons.push({ ruleId: 'FAULTY_EU_LEGAL_GUARANTEE', text: noticed <= oneYear ? `You noticed it within 1 year of delivery, so the defect is presumed to have existed at delivery (in some countries this period is 2 years); the seller would have to prove otherwise (until ${fmt(oneYear)}).` : 'You noticed it more than 1 year after delivery. In most countries you would then need to show the defect was there at delivery (some countries presume this for 2 years).' });
    a.reasons.push({ ruleId: 'FAULTY_EU_REMEDIES', text: f.repairOrReplaceAlreadyFailed ? 'Because a repair or replacement has already failed, you may be entitled to a price reduction or to end the contract and be refunded, unless the fault is only minor.' : 'You can choose a free repair or replacement first. A price reduction or refund becomes possible if that is impossible, not done in a reasonable time, fails again, or the fault is serious (not for a minor fault).' });
  } else {
    const d30 = addDays(del, 30), m6 = addMonths(del, 6), y6 = addYears(del, 6), y5 = addYears(del, 5);
    a.deadlines.push({ label: 'Short-term right to reject (30 days from delivery)', date: fmt(d30), note: 'Counted from the first day after delivery; exact start can differ if installation was needed.' }, { label: 'Court claim limit (England/Wales 6 years; Scotland 5 years)', date: `${fmt(y6)} / ${fmt(y5)}`, note: 'CAA/gov.uk state 6 and 5 years; Northern Ireland is not stated on the pages read.' });
    a.state = 'may_qualify';
    if (noticed <= d30) a.reasons.push({ ruleId: 'FAULTY_UK_CRA_TIERS', text: `You noticed the problem within 30 days of delivery. You may be able to reject the goods and get a refund (until about ${fmt(d30)}).` });
    else if (noticed <= m6) a.reasons.push({ ruleId: 'FAULTY_UK_CRA_TIERS', text: `You noticed it within 6 months of delivery. The goods are presumed faulty at delivery unless the seller proves otherwise, so you can ask for a repair or replacement (until ${fmt(m6)}).` });
    else a.reasons.push({ ruleId: 'FAULTY_UK_CRA_TIERS', text: 'After 6 months you may be asked to show the fault was there at delivery. You can still claim, generally for up to 6 years (5 in Scotland).' });
    if (f.repairOrReplaceAlreadyFailed) a.reasons.push({ ruleId: 'FAULTY_UK_CRA_TIERS', text: 'A repair or replacement has already failed, so you may be able to ask for a price reduction or to reject the goods. A refund may be reduced for use.' });
    if (noticed > y6) { a.state = 'does_not_appear_to_qualify'; a.reasons.push({ ruleId: 'FAULTY_UK_CRA_TIERS', text: 'This is beyond the 6-year (5 in Scotland) limit stated by gov.uk.' }); }
  }
  a.evidenceToGather = ['Receipt or order confirmation', 'Delivery date proof', 'Photos or video showing the fault and when it appeared', 'Any repair/replacement requests and replies'];
  return a;
}

/* ------------------------------ 4. 14-day withdrawal ------------------------------ */
export interface WithdrawalFacts { jurisdiction: 'EU' | 'UK'; kind: 'goods' | 'service'; contractOrDeliveryDate: string; today: string; excludedItem: boolean | null; boughtOnlineOrRemotely: boolean | null; boughtFromBusiness: boolean }

export function assessWithdrawal(f: WithdrawalFacts): ClaimAssessment {
  const a = empty('withdrawal_14_day', f.jurisdiction);
  const start = parseDay(f.contractOrDeliveryDate), today = parseDay(f.today);
  if (!start) return bad(a, f.kind === 'goods' ? 'Delivery date' : 'Contract date'); if (!today) return bad(a, 'Today');
  if (f.boughtOnlineOrRemotely === null) a.missing.push('Did you buy it online, by phone or mail order (not in a shop)?');
  if (f.excludedItem === null) a.missing.push('Is it personalised/made to order, perishable, sealed hygiene/media you opened, or a dated ticket/booking?');
  if (a.missing.length) return a;
  const base = f.jurisdiction === 'EU' ? 'WITHDRAW_EU_14D' : 'WITHDRAW_UK_14D';
  if (!f.boughtFromBusiness || !f.boughtOnlineOrRemotely) { a.state = 'does_not_appear_to_qualify'; a.reasons.push({ ruleId: base, text: 'The 14-day right applies to purchases from a business made online, by phone or by mail order, not to ordinary shop purchases or sales by private individuals.' }); return a; }
  if (f.excludedItem) { a.state = 'does_not_appear_to_qualify'; a.reasons.push({ ruleId: base, text: 'Some items and bookings are excluded (for example personalised goods, perishables, opened sealed media/hygiene items, tickets or accommodation for a specific date).' }); return a; }
  const raw = addDays(start, 14);
  const last = f.jurisdiction === 'EU' ? nextWeekday(raw) : raw;
  a.facts = [{ label: f.kind === 'goods' ? 'Delivered' : 'Contract made', value: f.contractOrDeliveryDate }];
  a.deadlines.push({ label: 'Last day to tell the seller you are withdrawing', date: fmt(last), note: f.jurisdiction === 'EU' ? 'Moves to the next working day if the 14th day is a weekend; public holidays are not applied by this tool.' : 'UK: tell the seller within 14 days of receiving the item; then you have a further 14 days to send it back.' });
  if (today > last) { a.state = 'does_not_appear_to_qualify'; a.reasons.push({ ruleId: base, text: `The 14-day period ended on ${fmt(last)}. If the seller never told you about this right, the period may be longer (UK gov.uk: up to 12 months).` }); return a; }
  a.state = 'may_qualify';
  a.reasons.push({ ruleId: base, text: `You can withdraw without giving a reason until ${fmt(last)}. The seller should refund the price and standard delivery within 14 days of being told (it may wait for the goods or proof of return).` });
  a.evidenceToGather = ['Order confirmation', 'Delivery date', 'A dated written withdrawal message to the seller', 'Proof of posting the item back'];
  return a;
}

/* ------------------------------ 5. Unauthorised charge / billing error ------------------------------ */
export interface ChargeFacts { jurisdiction: Jurisdiction; paidWith: 'credit_card' | 'debit_card' | 'other'; statementDateFirstShowingCharge: string; today: string; reason: 'not_mine' | 'wrong_amount' | 'not_delivered' | 'other'; singleItemPrice?: number }

export function assessCharge(f: ChargeFacts): ClaimAssessment {
  const a = empty('unauthorised_charge', f.jurisdiction);
  const st = parseDay(f.statementDateFirstShowingCharge), today = parseDay(f.today);
  if (!st) return bad(a, 'Date of the statement that first showed the charge'); if (!today) return bad(a, 'Today');
  if (f.jurisdiction === 'US' && f.paidWith === 'credit_card') {
    const last = addDays(st, 60);
    a.deadlines.push({ label: 'Written billing-error notice must reach the card company by', date: fmt(last), note: 'Use the "billing inquiries" address on the statement (may differ from the payment address).' });
    if (f.reason === 'other') { a.state = 'needs_more_information'; a.missing.push('What is wrong with the charge? (not mine, wrong amount, not delivered as agreed, or ask for documentation)'); return a; }
    a.state = today <= last ? 'may_qualify' : 'does_not_appear_to_qualify';
    a.reasons.push({ ruleId: 'BILLING_US_FCBA_NOTICE', text: today <= last ? `Federal billing-error rules cover unauthorised charges, wrong amounts, goods or services not accepted or not delivered as agreed. Written notice must reach the issuer within 60 days of the first statement showing the charge (by ${fmt(last)}). The issuer must acknowledge within 30 days and resolve within two billing cycles (no more than 90 days); you need not pay the disputed amount meanwhile.` : `The 60-day window for a written billing-error notice ended on ${fmt(last)}. Contact the card issuer anyway; other card-network or issuer routes may exist, but this tool cannot confirm them.` });
    if (f.reason === 'not_mine') a.reasons.push({ ruleId: 'BILLING_US_FCBA_AGENCY_PAGES', text: 'Federal law limits your responsibility for unauthorised credit-card charges to $50. Tell the issuer straight away; it can also be a sign of identity theft.' });
    a.evidenceToGather = ['Statement page showing the charge', 'Receipts, order confirmations or the absence of any', 'Your messages to the merchant', 'Copies (not originals) of documents'];
    return a;
  }
  if (f.jurisdiction === 'UK' && f.paidWith === 'credit_card' && (f.reason === 'not_delivered') && f.singleItemPrice !== undefined) {
    const ok = f.singleItemPrice > 100 && f.singleItemPrice <= 30000;
    a.state = ok ? 'may_qualify' : 'does_not_appear_to_qualify';
    a.reasons.push({ ruleId: 'BILLING_UK_S75', text: ok ? 'Under section 75 of the Consumer Credit Act 1974, where you paid by credit card for a single item priced over £100 and up to £30,000 and the seller breached the contract, the card provider can be jointly liable with the seller.' : 'Section 75 covers single items priced over £100 and up to £30,000; this one falls outside that range.' });
    a.evidenceToGather = ['Order confirmation and price', 'Statement showing the card payment', 'Your messages to the seller'];
    return a;
  }
  a.state = 'outside_scope';
  a.reasons.push({ ruleId: 'BILLING_NOT_VERIFIED', text: 'This tool only has verified rules for US credit-card billing errors and UK section 75 credit-card claims. For other cases, contact your card issuer or bank right away and ask what dispute route applies; do not wait.' });
  return a;
}
