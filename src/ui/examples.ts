/** Example dates are built from today so every example stays inside its claim window during judging. */
const day = (daysAgo: number) => { const d = new Date(Date.now() - daysAgo * 86_400_000); return d; };
const iso = (d: Date) => d.toISOString().slice(0, 10);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pretty = (d: Date) => `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
export interface Example { label: string; text: string }
export function makeExamples(): Example[] {
  return [
    { label: 'Delayed flight', text: `Flight update\nYour flight MAD to ATH on ${pretty(day(10))} landed 250 minutes later than planned.\nAirline: Example Air (fictional)\nBooking reference: DEMO123` },
    { label: 'Bumped from a US flight', text: `You were denied boarding on flight JFK to LAX on ${pretty(day(5))} because the flight was oversold. Airline: Example Air (fictional). Your ticket cost $300. The alternate flight landed 90 minutes later than planned.` },
    { label: 'Delayed train', text: `Train delay notice\nYour train on ${pretty(day(6))} arrived 75 minutes late at its destination. Ticket: single, £48.00. Operator: Example Rail (fictional)` },
    { label: 'Lost luggage', text: `Baggage report\nYour checked suitcase was delayed on arrival on ${pretty(day(4))} and delivered on ${pretty(day(2))}. Property irregularity report filed at the airport. Airline: Example Air (fictional).` },
    { label: 'Parcel never came', text: `Order confirmation — Lumen Goods (fictional)\nOrder placed: ${pretty(day(40))}\nItem: desk lamp\nTotal charged: £24.99\nEstimated delivery: ${pretty(day(33))}\nTracking has not updated and it has not arrived.` },
    { label: 'Holiday cancelled', text: `Your package holiday to the resort has been cancelled by the tour operator.\nTour operator: Sunway Holidays (fictional)\n Cancellation notice sent on ${pretty(day(5))}. Total paid: £1,800.00 (fictional example)` },
    { label: 'Concert cancelled', text: `Your concert on ${pretty(day(-20))} has been cancelled by the organiser. Tickets: 2 x £60.00 bought from Example Tickets (fictional). Refunds are not available for cancelled events according to the booking terms.` },
    { label: 'Surprise subscription', text: `Your free trial ended and your monthly subscription renewal was charged on ${pretty(day(2))} for $14.99. You signed up on ${pretty(day(9))} and had already cancelled.\nMerchant: Streamly (fictional)` },
    { label: 'Charge I don’t recognise', text: `Card statement dated ${iso(day(14))}\n${iso(day(16))}  GROCERY MART  $23.40\n${iso(day(15))}  NORTHWIND GADGETS *INV  $59.00\nI do not recognise the Northwind Gadgets charge and did not authorise it.` },
    { label: 'India: bumped from a flight', text: `You were denied boarding on flight DEL to BOM on ${pretty(day(4))} because the flight was overbooked. Basic fare plus fuel charge: ₹5,200 (fictional example). The airline put you on a flight leaving 6 hours later.` },
    { label: 'India: UPI payment failed', text: `UPI transfer of ₹2,000 on ${pretty(day(3))} was debited from my account but not credited to the beneficiary. The money has not come back.` },
    { label: 'India: consumer complaint', text: `I paid ₹45,000 for a phone at Example Mart (fictional) on ${pretty(day(120))}. It stopped working on ${pretty(day(35))} and the seller refuses to refund. I want to file a consumer forum complaint.` },
  ];
}
export const EXAMPLES = makeExamples();
