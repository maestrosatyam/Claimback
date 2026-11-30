import type { ClaimAssessment, ClaimKind, Jurisdiction } from '../claims/types';
import { assessFlight, type FlightFacts } from '../claims/flight';
import { assessCharge, assessFaulty, assessOrder, assessWithdrawal } from '../claims/consumer';
import { assessBaggage, assessFlightUS, assessRail } from '../claims/transport';
import { assessGeneral, assessPackage, assessSubscription } from '../claims/more';
import { assessBankIN, assessFaultyIN, assessFlightIN, assessForum, assessOrderIN, assessRailIN } from '../claims/india';
import type { Extracted } from '../claims/extract';
import { diffDays, parseDay } from '../claims/dates';
import { detectKinds, suggestJurisdiction } from '../claims/detect';
import { extractCompany, extractItem, extractReference, regexExtract } from '../claims/regex';
import { lookupAirport, EU_MEMBER_ISO } from '../claims/airports';

export type Vals = Record<string, string>;
export interface Field { core?: boolean | ((v: Vals) => boolean); key: string; label: string; type: 'text' | 'date' | 'number' | 'select' | 'yn'; options?: [string, string][]; help?: string; extract?: string; showIf?: (v: Vals) => boolean }

const YNU: [string, string][] = [['', 'Not sure'], ['yes', 'Yes'], ['no', 'No']];
const JUR_ALL: [string, string][] = [['EU', 'European Union'], ['UK', 'United Kingdom'], ['US', 'United States']];

export const KINDS: { kind: ClaimKind; title: string; blurb: string; jurisdictions: [string, string][] }[] = [
  { kind: 'flight_disruption', title: 'My flight was delayed, cancelled or I was bumped', blurb: 'EU/UK compensation by distance; US refunds and bumping.', jurisdictions: [['EU', 'EU rules (Regulation 261/2004)'], ['UK', 'UK rules (UK261)'], ['US', 'US rules (Department of Transportation)'], ['IN', 'India (DGCA rules)']] },
  { kind: 'order_not_delivered', title: 'An online order has not arrived', blurb: 'Late or missing delivery from an online seller.', jurisdictions: [...JUR_ALL, ['IN', 'India']] },
  { kind: 'faulty_goods', title: 'Something I bought is faulty or not as described', blurb: 'Repair, replacement or refund rights.', jurisdictions: [...JUR_ALL, ['IN', 'India']] },
  { kind: 'withdrawal_14_day', title: 'I want to return something I bought online', blurb: 'The 14-day right to cancel distance purchases.', jurisdictions: [['EU', 'European Union'], ['UK', 'United Kingdom']] },
  { kind: 'rail_delay', title: 'My train was delayed', blurb: 'EU and UK rail delay compensation.', jurisdictions: [['UK', 'United Kingdom'], ['EU', 'European Union'], ['IN', 'India (Indian Railways)']] },
  { kind: 'baggage_problem', title: 'My luggage was delayed, damaged or lost', blurb: 'Airline baggage claims and their strict written deadlines.', jurisdictions: [['EU', 'European Union'], ['UK', 'United Kingdom'], ['US', 'United States']] },
  { kind: 'package_holiday', title: 'My package holiday was cancelled or went wrong', blurb: 'Refund within 14 days, termination fees, price reductions.', jurisdictions: [['UK', 'United Kingdom'], ['EU', 'European Union']] },
  { kind: 'subscription_charge', title: 'A subscription or free trial charged me', blurb: 'What applies today for cancelling and getting a refund.', jurisdictions: [['US', 'United States'], ['UK', 'United Kingdom'], ['EU', 'European Union']] },
  { kind: 'general_complaint', title: 'Something else went wrong (event, service, anything)', blurb: 'A clear message and the official help routes — no guessing at the law.', jurisdictions: [['UK', 'United Kingdom'], ['EU', 'European Union'], ['US', 'United States'], ['IN', 'India']] },
  { kind: 'consumer_forum', title: 'File a consumer complaint (India)', blurb: 'Which commission, fee, deadline, and an outline for e-Jagriti.', jurisdictions: [['IN', 'India']] },
  { kind: 'unauthorised_charge', title: "A card charge is wrong or I didn't agree to it", blurb: 'Billing errors, unauthorised or failed payments.', jurisdictions: [['US', 'United States'], ['UK', 'United Kingdom'], ['EU', 'European Union'], ['IN', 'India (RBI rules: UPI, cards, banks)']] },
];

export const FIELDS: Record<ClaimKind, Field[]> = {
  flight_disruption: [
    { core: true, key: 'origin', label: 'Departure airport (3-letter code, e.g. MAD)', type: 'text', extract: 'origin_iata' },
    { core: true, key: 'destination', label: 'Final destination airport (3-letter code)', type: 'text', extract: 'destination_iata' },
    { key: 'flightDate', label: 'Flight date', type: 'date', extract: 'flight_date' },
    { core: true, key: 'disruption', label: 'What happened?', type: 'select', options: [['', 'Choose…'], ['delay', 'Delayed'], ['cancellation', 'Cancelled'], ['denied_boarding', 'Denied boarding (bumped)']] },
    { core: true, key: 'delay', label: 'Minutes late arriving at your FINAL destination', type: 'number', extract: 'delay_minutes', showIf: (v) => v.disruption === 'delay' || (v.disruption === 'denied_boarding' && v.jurisdiction === 'US' && v.noAlt !== 'yes'), help: 'Use the actual arrival time, not the departure delay. (Bumped in the US: how late the replacement flight arrived.)' },
    { key: 'oversold', label: 'Did the airline say the flight was oversold?', type: 'yn', showIf: (v) => v.jurisdiction === 'US' && v.disruption === 'denied_boarding' },
    { key: 'noAlt', label: 'Did the airline fail to arrange another flight?', type: 'yn', showIf: (v) => v.jurisdiction === 'US' && v.disruption === 'denied_boarding' },
    { key: 'fare', label: 'One-way fare (US bump: ticket price; India: basic fare plus fuel charge from your e-ticket)', type: 'number', extract: 'amount', showIf: (v) => (v.jurisdiction === 'US' && v.disruption === 'denied_boarding') || (v.jurisdiction === 'IN' && (v.disruption === 'denied_boarding' || (v.disruption === 'cancellation' && v.noticeDays !== '' && Number(v.noticeDays) < 14))) },
    { key: 'alt1h', label: 'Did the airline arrange another flight leaving within 1 hour of yours?', type: 'yn', showIf: (v) => v.jurisdiction === 'IN' && v.disruption === 'denied_boarding' },
    { key: 'alt24h', label: 'Did the other flight leave within 24 hours of your original?', type: 'yn', showIf: (v) => v.jurisdiction === 'IN' && v.disruption === 'denied_boarding' && v.alt1h === 'no' },
    { key: 'blockTime', label: 'Scheduled flight time', type: 'select', options: [['', 'Choose…'], ['upto1', 'Up to 1 hour'], ['1to2', 'More than 1, up to 2 hours'], ['over2', 'Over 2 hours']], showIf: (v) => v.jurisdiction === 'IN' && v.disruption === 'cancellation' && v.noticeDays !== '' && Number(v.noticeDays) < 14 },
    { key: 'altAccepted', label: 'Was another flight offered that was acceptable to you?', type: 'yn', showIf: (v) => v.jurisdiction === 'IN' && v.disruption === 'cancellation' && v.noticeDays !== '' && Number(v.noticeDays) < 14 },
    { core: true, key: 'noticeDays', label: 'Days before departure you were told about the cancellation', type: 'number', showIf: (v) => v.disruption === 'cancellation' },
    { key: 'rerouted', label: 'Were you offered another flight?', type: 'yn', showIf: (v) => (v.jurisdiction === 'EU' || v.jurisdiction === 'UK') && v.disruption === 'cancellation' && v.noticeDays !== '' && Number(v.noticeDays) < 14 },
    { key: 'rerouteEarly', label: 'It left how many minutes BEFORE your original time? (0 if later)', type: 'number', showIf: (v) => v.disruption === 'cancellation' && v.rerouted === 'yes' && v.noticeDays !== '' && Number(v.noticeDays) < 14 },
    { key: 'rerouteLate', label: 'It arrived how many minutes AFTER your original arrival? (0 if earlier)', type: 'number', showIf: (v) => v.disruption === 'cancellation' && v.rerouted === 'yes' && v.noticeDays !== '' && Number(v.noticeDays) < 14 },
    { core: true, key: 'departs', label: 'Did the flight depart from the chosen area (EU member state / UK)?', type: 'yn', showIf: (v) => (v.jurisdiction === 'EU' || v.jurisdiction === 'UK') },
    { core: true, key: 'arrivesOnCarrier', label: 'If not: did it arrive there on an airline of that area?', type: 'yn', showIf: (v) => v.departs === 'no' },
    { key: 'extraordinary', label: 'Does the airline say it was caused by extraordinary circumstances (weather, strike, etc.)?', type: 'yn', showIf: (v) => (v.jurisdiction === 'EU' || v.jurisdiction === 'UK') },
    { key: 'normalFare', label: 'Was it a normal paid ticket (not free or heavily reduced)?', type: 'yn', showIf: (v) => (v.jurisdiction === 'EU' || v.jurisdiction === 'UK') },
  ],
  order_not_delivered: [
    { core: true, key: 'orderDate', label: 'Order date', type: 'date', extract: 'order_date' },
    { core: (v) => v.jurisdiction === 'IN', key: 'promisedDate', label: 'Delivery date the seller promised (leave empty if none)', type: 'date', extract: 'promised_delivery_date' },
    { key: 'delivered', label: 'Has it arrived?', type: 'select', options: [['no', 'No'], ['yes', 'Yes']] },
    { key: 'essential', label: 'Did you tell the seller delivery on time was essential (e.g. for an event)?', type: 'yn' },
    { key: 'creditApp', label: 'Did you apply for store credit as part of the order?', type: 'yn', showIf: (v) => v.jurisdiction === 'US' },
    { key: 'merchant', label: 'Seller (optional, for the message)', type: 'text', extract: 'merchant' },
    { key: 'amount', label: 'Amount paid (optional)', type: 'number', extract: 'amount' },
    { key: 'currency', label: 'Currency', type: 'select', options: [['EUR', 'EUR'], ['GBP', 'GBP'], ['USD', 'USD']], extract: 'currency' },
  ],
  faulty_goods: [
    { core: true, key: 'deliveryDate', label: 'Delivery date', type: 'date', extract: 'delivery_date' },
    { core: true, key: 'noticedDate', label: 'Date you noticed the problem', type: 'date', extract: 'defect_noticed_date' },
    { key: 'business', label: 'Bought from a business (not a private person)?', type: 'select', options: [['yes', 'Yes, a business'], ['no', 'No, a private person']] },
    { key: 'secondHand', label: 'Second-hand item?', type: 'yn' },
    { key: 'failedFix', label: 'Has a repair or replacement already failed?', type: 'yn' },
    { key: 'arrivedDamaged', label: 'Did it arrive damaged (broken in the post/courier)?', type: 'yn' },
    { key: 'merchant', label: 'Seller (optional)', type: 'text', extract: 'merchant' },
    { key: 'amount', label: 'Amount paid (optional)', type: 'number', extract: 'amount' },
    { key: 'currency', label: 'Currency', type: 'select', options: [['EUR', 'EUR'], ['GBP', 'GBP'], ['USD', 'USD']], extract: 'currency' },
  ],
  withdrawal_14_day: [
    { key: 'kind', label: 'Goods or a service?', type: 'select', options: [['goods', 'Goods'], ['service', 'Service']] },
    { core: true, key: 'date', label: 'Date you received the goods (or made the contract for a service)', type: 'date', extract: 'delivery_date' },
    { core: true, key: 'remote', label: 'Bought online / by phone / mail order (not in a shop)?', type: 'yn' },
    { core: true, key: 'excluded', label: 'Personalised, perishable, opened sealed media/hygiene item, or a dated ticket/booking?', type: 'yn' },
    { key: 'merchant', label: 'Seller (optional)', type: 'text', extract: 'merchant' },
    { key: 'amount', label: 'Amount paid (optional)', type: 'number', extract: 'amount' },
    { key: 'currency', label: 'Currency', type: 'select', options: [['EUR', 'EUR'], ['GBP', 'GBP'], ['USD', 'USD']], extract: 'currency' },
  ],
  rail_delay: [
    { core: true, key: 'journeyDate', label: 'Date of the journey', type: 'date', extract: 'journey_date' },
    { core: true, key: 'delay', label: 'Minutes late arriving at your final destination', type: 'number', extract: 'delay_minutes' },
    { core: (v) => v.jurisdiction !== 'IN', key: 'ticket', label: 'What kind of ticket?', type: 'select', showIf: (v) => v.jurisdiction !== 'IN', options: [['', 'Choose…'], ['single', 'Single'], ['return_one_leg', 'Return — one leg delayed'], ['return_both', 'Return — both journeys delayed'], ['season', 'Season ticket / pass']] },
    { core: true, key: 'price', label: 'Price you paid', type: 'number', extract: 'amount', showIf: (v) => v.ticket !== 'season' },
    { key: 'currency', label: 'Currency', type: 'select', options: [['GBP', 'GBP'], ['EUR', 'EUR'], ['INR', 'INR']], extract: 'currency' },
    { key: 'refundTaken', label: 'Did you take a full refund for this ticket?', type: 'yn', showIf: (v) => v.jurisdiction !== 'IN' },
    { core: (v) => v.jurisdiction === 'IN', key: 'tdr', label: 'Did you file a TDR online before the train actually left, and not travel?', type: 'yn', showIf: (v) => v.jurisdiction === 'IN' },
    { key: 'knewBeforeBuying', label: 'Were you told about the delay before you bought the ticket?', type: 'yn', showIf: (v) => v.jurisdiction === 'EU' },
    { key: 'merchant', label: 'Train company (optional, for the message)', type: 'text', extract: 'merchant' },
  ],
  baggage_problem: [
    { core: true, key: 'problem', label: 'What happened to your bag?', type: 'select', options: [['', 'Choose…'], ['delayed', 'Delayed'], ['damaged', 'Damaged'], ['lost', 'Lost']] },
    { core: true, key: 'arrivalDate', label: 'Date your flight arrived', type: 'date', extract: 'flight_date' },
    { key: 'receivedDate', label: 'Date you got the bag back (starts the written-complaint clock)', type: 'date', extract: 'received_date', showIf: (v) => v.problem === 'delayed' || v.problem === 'damaged' },
    { key: 'international', label: 'Was it an international trip?', type: 'yn', showIf: (v) => v.jurisdiction === 'US' },
    { key: 'hoursDelayed', label: 'Hours between landing and getting the bag', type: 'number', showIf: (v) => v.jurisdiction === 'US' && v.problem === 'delayed' },
    { key: 'feePaid', label: 'Checked-bag fee you paid (US refund)', type: 'number', showIf: (v) => v.jurisdiction === 'US' && v.problem !== 'damaged' },
    { key: 'reportFiled', label: 'Did you file a report with the airline at the airport?', type: 'yn' },
    { key: 'merchant', label: 'Airline (optional, for the message)', type: 'text', extract: 'merchant' },
  ],
  package_holiday: [
    { core: true, key: 'who', label: 'What happened?', type: 'select', options: [['', 'Choose…'], ['organiser', 'The holiday company cancelled'], ['me', 'I cancelled'], ['problem', 'Something went wrong during the trip']] },
    { core: true, key: 'eventDate', label: 'Date of the cancellation (or of the problem)', type: 'date', extract: 'cancellation_date' },
    { key: 'unavoidable', label: 'Unavoidable, extraordinary circumstances at the destination (natural disaster, war, health emergency)?', type: 'yn', showIf: (v) => v.who === 'me' },
    { key: 'refundReceived', label: 'Have you already been refunded?', type: 'yn', showIf: (v) => v.who === 'organiser' },
    { key: 'amount', label: 'Amount paid (optional)', type: 'number', extract: 'amount' },
    { key: 'currency', label: 'Currency', type: 'select', options: [['GBP', 'GBP'], ['EUR', 'EUR']], extract: 'currency' },
    { key: 'merchant', label: 'Holiday company (optional, for the message)', type: 'text', extract: 'merchant' },
  ],
  subscription_charge: [
    { core: true, key: 'chargeDate', label: 'Date of the charge', type: 'date', extract: 'charge_date' },
    { core: true, key: 'cancelledBefore', label: 'Had you already cancelled before this charge?', type: 'yn' },
    { key: 'signedUpDate', label: 'Date you signed up (optional)', type: 'date', extract: 'signup_date' },
    { key: 'paidWith', label: 'How did you pay?', type: 'select', options: [['credit_card', 'Credit card'], ['debit_card', 'Debit card'], ['other', 'Something else']] },
    { key: 'merchant', label: 'Company (optional, for the message)', type: 'text', extract: 'merchant' },
    { key: 'amount', label: 'Amount (optional)', type: 'number', extract: 'amount' },
    { key: 'currency', label: 'Currency', type: 'select', options: [['EUR', 'EUR'], ['GBP', 'GBP'], ['USD', 'USD']], extract: 'currency' },
  ],
  consumer_forum: [
    { core: true, key: 'consideration', label: 'How much did you pay (₹) for the goods or service?', type: 'number', extract: 'amount' },
    { core: true, key: 'causeDate', label: 'Date the problem arose', type: 'date', extract: 'cause_date' },
    { core: true, key: 'issue', label: 'What kind of problem?', type: 'select', options: [['', 'Choose…'], ['defect', 'A defective product'], ['deficiency', 'Poor or missing service'], ['unfair_practice', 'An unfair trade practice (e.g. refused refund)']] },
    { key: 'commercial', label: 'Was it bought for resale or business?', type: 'yn' },
    { key: 'triedSeller', label: 'Have you already written to the seller?', type: 'yn' },
    { key: 'merchant', label: 'Seller (for the outline)', type: 'text', extract: 'merchant' },
    { key: 'what', label: 'Short description of what happened', type: 'text' },
    { key: 'place', label: 'Where you live or work (for the filing location)', type: 'text' },
  ],
  general_complaint: [
    { core: true, key: 'what', label: 'In a sentence or two: what went wrong?', type: 'text' },
    { core: true, key: 'want', label: 'What do you want?', type: 'select', options: [['', 'Choose…'], ['a refund', 'A refund'], ['a replacement', 'A replacement'], ['a repair', 'A repair'], ['an explanation and an apology', 'An explanation and apology'], ['compensation for my costs', 'Compensation for my costs']] },
    { key: 'incidentDate', label: 'When did it happen?', type: 'date', extract: 'incident_date' },
    { key: 'event', label: 'Is it about a cancelled event or ticket?', type: 'yn' },
    { key: 'merchant', label: 'Company (optional)', type: 'text', extract: 'merchant' },
    { key: 'amount', label: 'Amount (optional)', type: 'number', extract: 'amount' },
    { key: 'currency', label: 'Currency', type: 'select', options: [['GBP', 'GBP'], ['EUR', 'EUR'], ['USD', 'USD']], extract: 'currency' },
  ],
  unauthorised_charge: [
    { core: (v) => v.jurisdiction !== 'IN', key: 'paidWith', label: 'How did you pay?', type: 'select', options: [['credit_card', 'Credit card'], ['debit_card', 'Debit card'], ['other', 'Something else']], showIf: (v) => v.jurisdiction !== 'IN' },
    { core: (v) => v.jurisdiction !== 'IN', key: 'statementDate', label: 'Date of the statement that first showed the charge', type: 'date', extract: 'statement_date', showIf: (v) => v.jurisdiction !== 'IN' },
    { core: true, key: 'reason', label: "What's wrong?", type: 'select', options: [['', 'Choose…'], ['not_mine', "I didn't make or agree to it"], ['wrong_amount', 'Wrong amount'], ['not_delivered', "I didn't get what I paid for"], ['failed_txn', 'A payment failed but my account was debited (India)'], ['other', 'Something else']] },
    { core: true, key: 'workingDays', label: 'Working days between the transaction and you telling your bank', type: 'number', showIf: (v) => v.jurisdiction === 'IN' && v.reason === 'not_mine' },
    { core: (v) => Number(v.workingDays) > 3 && Number(v.workingDays) <= 7, key: 'accountType', label: 'Type of account', type: 'select', options: [['', 'Choose…'], ['bsbd', 'Basic savings (BSBD)'], ['other_savings', 'Other savings, wallet, small business, credit card up to ₹5 lakh'], ['current_large', 'Other current account / credit card above ₹5 lakh']], showIf: (v) => v.jurisdiction === 'IN' && v.reason === 'not_mine' && Number(v.workingDays) > 3 && Number(v.workingDays) <= 7 },
    { core: true, key: 'sharedCreds', label: 'Did you share your OTP, PIN or password with anyone?', type: 'yn', showIf: (v) => v.jurisdiction === 'IN' && v.reason === 'not_mine' },
    { core: true, key: 'txnType', label: 'What kind of payment?', type: 'select', options: [['', 'Choose…'], ['upi_transfer', 'UPI transfer to a person'], ['imps', 'IMPS'], ['upi_merchant', 'UPI merchant payment'], ['atm', 'ATM (cash not dispensed)'], ['pos', 'Card at a shop (PoS)']], showIf: (v) => v.jurisdiction === 'IN' && v.reason === 'failed_txn' },
    { core: true, key: 'txnDate', label: 'Date of the transaction', type: 'date', extract: 'statement_date', showIf: (v) => v.jurisdiction === 'IN' && v.reason === 'failed_txn' },
    { key: 'resolvedDate', label: 'Date the money came back (leave empty if it has not)', type: 'date', showIf: (v) => v.jurisdiction === 'IN' && v.reason === 'failed_txn' },
    { key: 'price', label: 'Price of the single item (UK card claims only)', type: 'number', showIf: (v) => v.jurisdiction === 'UK' && v.reason === 'not_delivered' },
    { key: 'merchant', label: 'Merchant (optional)', type: 'text', extract: 'merchant' },
    { key: 'amount', label: 'Amount (optional)', type: 'number', extract: 'amount' },
    { key: 'currency', label: 'Currency', type: 'select', options: [['EUR', 'EUR'], ['GBP', 'GBP'], ['USD', 'USD']], extract: 'currency' },
  ],
};

const yn = (s: string | undefined): boolean | null => (s === 'yes' ? true : s === 'no' ? false : null);
const ynU = (s: string | undefined): boolean | 'unknown' => (s === 'yes' ? true : s === 'no' ? false : 'unknown');
const num = (s: string | undefined): number | null => (s === undefined || s.trim() === '' || Number.isNaN(Number(s)) ? null : Number(s));

/** Single place that turns confirmed form values into an assessment. Pure; same output with and without any model. */
export function compute(kind: ClaimKind, j: Jurisdiction, v: Vals, today: string): ClaimAssessment {
  switch (kind) {
    case 'flight_disruption': {
      if (j === 'IN') return assessFlightIN({ disruption: (v.disruption || 'delay') as 'delay', fareWithFuel: num(v.fare), noticeDays: num(v.noticeDays), blockTime: (v.blockTime ?? '') as 'upto1', alternateWithin24h: yn(v.alt24h), alternateAccepted: yn(v.altAccepted), alternateWithin1h: yn(v.alt1h), delayMinutes: num(v.delay), extraordinaryCited: ynU(v.extraordinary) });
      if (j === 'US') return assessFlightUS({ origin: v.origin ?? '', destination: v.destination ?? '', disruption: (v.disruption || 'delay') as 'delay', arrivalDelayMinutes: num(v.delay), noAlternateOffered: v.noAlt === 'yes', fare: num(v.fare), oversold: yn(v.oversold) });
      const f: FlightFacts = {
        regime: j === 'UK' ? 'UK' : 'EU', origin: v.origin ?? '', destination: v.destination ?? '',
        disruption: (v.disruption || 'delay') as FlightFacts['disruption'], arrivalDelayMinutes: num(v.delay), noticeDays: num(v.noticeDays),
        reroute: v.rerouted === 'yes' ? { departEarlyMinutes: num(v.rerouteEarly) ?? 0, arriveLateMinutes: num(v.rerouteLate) ?? 0 } : null,
        departsFromRegimeArea: yn(v.departs), arrivesInRegimeAreaOnRegimeCarrier: yn(v.arrivesOnCarrier), airlineCitedExtraordinary: ynU(v.extraordinary), paidTicketNormalFare: yn(v.normalFare),
      };
      if (!v.disruption) { const a = assessFlight({ ...f, origin: '', destination: '' }); a.missing = ['What happened to your flight?', ...a.missing.filter((m) => !m.includes('airport'))]; return a; }
      return assessFlight(f);
    }
    case 'order_not_delivered': if (j === 'IN') return assessOrderIN({ orderDate: v.orderDate ?? '', promisedDate: v.promisedDate ? v.promisedDate : null, today, delivered: v.delivered === 'yes' }); return assessOrder({ jurisdiction: j, orderDate: v.orderDate ?? '', promisedDate: v.promisedDate ? v.promisedDate : null, today, delivered: v.delivered === 'yes', timeWasEssential: v.essential === 'yes', paidByCreditApplication: v.creditApp === 'yes' });
    case 'faulty_goods': if (j === 'IN') return assessFaultyIN({ deliveryDate: v.deliveryDate ?? '', noticedDate: v.noticedDate ?? '', today, business: v.business !== 'no' }); return assessFaulty({ jurisdiction: j, deliveryDate: v.deliveryDate ?? '', defectNoticedDate: v.noticedDate ?? '', today, boughtFromBusiness: v.business !== 'no', secondHand: v.secondHand === 'yes', repairOrReplaceAlreadyFailed: v.failedFix === 'yes', arrivedDamaged: v.arrivedDamaged === 'yes' });
    case 'withdrawal_14_day': if (j === 'IN' || j === 'US') return notCovered(kind, j); return assessWithdrawal({ jurisdiction: j === 'UK' ? 'UK' : 'EU', kind: v.kind === 'service' ? 'service' : 'goods', contractOrDeliveryDate: v.date ?? '', today, excludedItem: yn(v.excluded), boughtOnlineOrRemotely: yn(v.remote), boughtFromBusiness: true });
    case 'rail_delay': if (j === 'IN') return assessRailIN({ delayMinutes: num(v.delay), price: num(v.price), tdrBeforeDeparture: yn(v.tdr) }); if (j === 'US') return notCovered(kind, j); return assessRail({ jurisdiction: j === 'UK' ? 'UK' : 'EU', delayMinutes: num(v.delay), price: num(v.price), ticket: (v.ticket ?? '') as 'single', journeyDate: v.journeyDate ?? '', today, knewBeforeBuying: yn(v.knewBeforeBuying), refundTaken: yn(v.refundTaken), currency: v.currency ?? '' });
    case 'baggage_problem': if (j === 'IN') return notCovered(kind, j); return assessBaggage({ jurisdiction: j, problem: (v.problem ?? '') as 'delayed', arrivalDate: v.arrivalDate ?? '', receivedDate: v.receivedDate ?? '', today, hoursDelayed: num(v.hoursDelayed), international: yn(v.international), feePaid: num(v.feePaid), reportFiled: yn(v.reportFiled) });
    case 'package_holiday': if (j === 'IN' || j === 'US') return notCovered(kind, j); return assessPackage({ jurisdiction: j === 'UK' ? 'UK' : 'EU', who: (v.who ?? '') as 'me', eventDate: v.eventDate ?? '', today, unavoidableAtDestination: yn(v.unavoidable), refundReceived: yn(v.refundReceived), amountPaid: num(v.amount) });
    case 'subscription_charge': if (j === 'IN') return notCovered(kind, j); return assessSubscription({ jurisdiction: j, signedUpDate: v.signedUpDate ?? '', chargedDate: v.chargeDate ?? '', today, cancelledBefore: yn(v.cancelledBefore), onlineSignup: null, paidWith: (v.paidWith ?? '') as 'credit_card', trialConverted: null });
    case 'general_complaint': return assessGeneral({ jurisdiction: j, what: v.what ?? '', want: v.want ?? '', incidentDate: v.incidentDate ?? '', today, isEvent: v.event === 'yes' });
    case 'consumer_forum': return assessForum({ consideration: num(v.consideration), causeDate: v.causeDate ?? '', today, issue: (v.issue ?? '') as 'defect', triedSeller: yn(v.triedSeller), commercialPurpose: yn(v.commercial) });
    case 'unauthorised_charge': if (j === 'IN') return assessBankIN({ problem: v.reason === 'not_mine' ? 'unauthorised' : v.reason === 'failed_txn' ? 'failed' : '', workingDaysToReport: num(v.workingDays), accountType: (v.accountType ?? '') as 'bsbd', sharedCredentials: yn(v.sharedCreds), txnType: (v.txnType ?? '') as 'imps', txnDate: v.txnDate ?? '', resolvedDate: v.resolvedDate ?? '', today }); return assessCharge({ jurisdiction: j, paidWith: (v.paidWith || 'credit_card') as 'credit_card', statementDateFirstShowingCharge: v.statementDate ?? '', today, reason: (v.reason || 'other') as 'other', singleItemPrice: num(v.price) ?? undefined });
  }
}

/** Fill the form from validated extractions. Only valid fields are applied; the user still reviews every one. */
export function applyExtraction(kind: ClaimKind, v: Vals, fields: Extracted[]): Vals {
  const out = { ...v };
  for (const f of fields) {
    if (f.status === 'invalid') continue;
    for (const def of FIELDS[kind].filter((d) => d.extract === f.name)) if (!out[def.key]) out[def.key] = f.value;
  }
  if (kind === 'flight_disruption') {
    const fd = fields.find((f) => f.name === 'flight_date' && f.status !== 'invalid'), nd = fields.find((f) => f.name === 'cancellation_notice_date' && f.status !== 'invalid');
    const a = fd && parseDay(fd.value), b = nd && parseDay(nd.value);
    if (a && b && diffDays(b, a) >= 0) { out.noticeDays = String(diffDays(b, a)); if (!out.disruption) out.disruption = 'cancellation'; }
  }
  return out;
}

/** Safe deterministic defaults derived from what is already known. Only fills EMPTY fields; the UI marks them as read from the document. */
export function inferDefaults(kind: ClaimKind, j: Jurisdiction | null, v: Vals, text: string): { vals: Vals; filled: string[] } {
  const out = { ...v }; const filled: string[] = []; const set = (k: string, x: string) => { if (!out[k]) { out[k] = x; filled.push(k); } };
  if (kind === 'flight_disruption') {
    if (/\b(denied boarding|overbooked|bumped|offloaded)\b/i.test(text)) set('disruption', 'denied_boarding');
    else if (/\bcancel(?:led|ed)\b/i.test(text) && !/\bnot cancel/i.test(text)) set('disruption', 'cancellation');
    else if (out.delay || /\b(delayed|later than planned|late arrival)\b/i.test(text)) set('disruption', 'delay');
    const o = lookupAirport(out.origin ?? ''), d = lookupAirport(out.destination ?? '');
    if (j === 'IN') { const h = /(\d+(?:\.\d+)?)\s*hours?\s*later/i.exec(text); if (h) { set('alt1h', Number(h[1]) <= 1 ? 'yes' : 'no'); set('alt24h', Number(h[1]) <= 24 ? 'yes' : 'no'); } }
    if (o && j && j !== 'IN' && j !== 'US') {
      const inArea = (cc: string) => (j === 'UK' ? cc === 'GB' : EU_MEMBER_ISO.has(cc));
      set('departs', inArea(o.country) ? 'yes' : 'no');
      if (!inArea(o.country) && d && inArea(d.country)) { /* arriving carrier is unknowable from the document: leave the question open */ }
    }
  }
  if (kind === 'flight_disruption' && j === 'US') {
    if (/\boversold\b/i.test(text)) set('oversold', 'yes');
    if (/\bno (?:other|alternat\w+) (?:flight|transport\w*)\b|\bnot (?:offered|arranged) (?:any )?(?:another|alternat\w+)/i.test(text)) set('noAlt', 'yes');
    else if (/\b(alternate|alternative|replacement|next|rebooked)\b.*\bflight\b|\bflight\b.*\b(alternate|alternative|replacement|rebooked)\b/i.test(text)) set('noAlt', 'no');
  }
  if (kind === 'rail_delay') { if (/\b(single|one[- ]way)\b/i.test(text)) set('ticket', 'single'); else if (/\bseason\b/i.test(text)) set('ticket', 'season'); else if (/\breturn\b/i.test(text)) set('ticket', /\bboth\b/i.test(text) ? 'return_both' : 'return_one_leg'); }
  if (kind === 'baggage_problem') {
    if (/\bdamaged|broken|torn\b/i.test(text)) set('problem', 'damaged'); else if (/\b(lost|never (?:arrived|found))\b/i.test(text)) set('problem', 'lost'); else if (/\bdelayed|late|missing\b/i.test(text)) set('problem', 'delayed');
    if (/\b(report|PIR|property irregularity|mishandled)\b.*\b(filed|made|completed|issued)|\b(filed|made)\b.*\b(report|PIR)\b/i.test(text)) set('reportFiled', 'yes');
    if (j === 'US') { const o = lookupAirport(out.origin ?? ''); void o; }
  }
  if (kind === 'package_holiday') {
    if (/\bcancel(?:led|ed)\b.{0,25}\bby (?:the )?(?:tour operator|organi[sz]er|holiday company|us|the company|the agent)\b|\bwe (?:have )?cancel(?:led|ed)\b/i.test(text)) set('who', 'organiser');
    else if (/\bI (?:have )?cancel(?:led|ed)\b/i.test(text)) set('who', 'me');
    else if (/\b(complain|problem|not as described|dirty|noise|missing)\b/i.test(text)) set('who', 'problem');
  }
  if (kind === 'subscription_charge' && /\b(already cancel(?:led|ed)|had cancel(?:led|ed)|I cancel(?:led|ed) (?:it )?before|after (?:I )?cancel)/i.test(text)) set('cancelledBefore', 'yes');
  if (kind === 'unauthorised_charge' && j === 'IN') {
    if (/\b(debited|deducted)\b.*\b(not (?:credited|received|reflected)|failed)|\bfailed\b.*\b(debited|deducted)\b|\bpayment failed\b/i.test(text)) set('reason', 'failed_txn');
    if (/\bUPI\b.*\bmerchant\b|\bmerchant\b.*\bUPI\b/i.test(text)) set('txnType', 'upi_merchant'); else if (/\bIMPS\b/i.test(text)) set('txnType', 'imps'); else if (/\bUPI\b/i.test(text)) set('txnType', 'upi_transfer'); else if (/\bATM\b/i.test(text)) set('txnType', 'atm'); else if (/\b(PoS|point of sale|card machine)\b/i.test(text)) set('txnType', 'pos');
    if (out.statementDate && !out.txnDate) set('txnDate', out.statementDate);
  }
  if (kind === 'consumer_forum') {
    if (/\b(defective|faulty|stopped working|broken|not working)\b/i.test(text)) set('issue', 'defect'); else if (/\b(refus\w+ (?:to )?refund|unfair|misleading|false advert)\b/i.test(text)) set('issue', 'unfair_practice'); else if (/\b(service|delay|negligen\w+|not provided|deficien\w+)\b/i.test(text)) set('issue', 'deficiency');
    if (out.causeDate) { /* user confirms */ }
  }
  if (kind === 'general_complaint' || kind === 'consumer_forum') { const one = text.replace(/\s+/g, ' ').trim().slice(0, 220); if (one) set('what', one); if (/\b(concert|festival|event|gig|show|tickets?)\b/i.test(text)) set('event', 'yes'); }
  if (kind === 'order_not_delivered' && /\b(not (?:yet )?(?:arrived|delivered|received)|still waiting|never arrived|hasn.t arrived)\b/i.test(text)) set('delivered', 'no');
  if (kind === 'unauthorised_charge') {
    if (/\b(do not recognise|don.t recognise|did not authori[sz]e|unauthori[sz]ed|fraud)\b/i.test(text)) set('reason', 'not_mine');
    else if (/\b(charged twice|double charge|wrong amount|overcharged)\b/i.test(text)) set('reason', 'wrong_amount');
  }
  if (kind === 'faulty_goods' && /\bsecond[- ]hand|used\b/i.test(text) === false) set('business', 'yes');
  return { vals: out, filled };
}

export const isCore = (f: Field, v: Vals): boolean => (typeof f.core === 'function' ? f.core(v) : !!f.core);

function notCovered(kind: ClaimKind, j: Jurisdiction): ClaimAssessment {
  return { kind, jurisdiction: j, state: 'outside_scope', estimate: null, facts: [], reasons: [{ ruleId: 'GENERAL_NO_RULE', text: 'We have no verified rules for this kind of problem in the region you chose, so we will not guess. Use the “Something else” option for a clear message and the official help routes.' }], missing: [], deadlines: [], evidenceToGather: [], rulesVersion: '2026-11-26' };
}

export interface Analysis { kind: ClaimKind | null; jur: Jurisdiction | null; jurWhy: string; vals: Vals; prefilled: string[] }
/** Whole no-AI pipeline: detect the kind, suggest the region, pre-fill facts by pattern, infer safe defaults. Used by the app and by tests. */
export function analyse(text: string, locale = '', force?: ClaimKind): Analysis {
  const kind = force ?? detectKinds(text)[0]?.kind ?? null;
  const sug = suggestJurisdiction(text, locale);
  const allowed = kind ? KINDS.find((k) => k.kind === kind)!.jurisdictions.map((j) => j[0]) : [];
  const jur = (sug.jurisdiction && (!kind || allowed.includes(sug.jurisdiction)) ? sug.jurisdiction : kind ? (allowed[0] as Jurisdiction) : null) ?? null;
  if (!kind) return { kind, jur, jurWhy: sug.jurisdiction === jur ? sug.why : '', vals: {}, prefilled: [] };
  const pre = regexExtract(kind, text);
  const prefilled: string[] = []; for (const f of pre) for (const d of FIELDS[kind].filter((x) => x.extract === f.name)) prefilled.push(d.key);
  const base = applyExtraction(kind, {}, pre);
  const ref = extractReference(text), co = extractCompany(text), item = extractItem(text);
  if (ref) base.reference = ref; if (co && !base.merchant) base.merchant = co; if (item) base.item = item;
  const inf = inferDefaults(kind, jur, base, text);
  return { kind, jur, jurWhy: sug.jurisdiction === jur ? sug.why : '', vals: inf.vals, prefilled: [...prefilled, ...inf.filled] };
}
