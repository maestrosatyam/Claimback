/** Minimal RFC 5545 calendar file with all-day events and a 1-day-before alert. Generated locally; nothing is sent. */
export function icsFor(events: { date: string; title: string; note: string }[], now = new Date()): string {
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Claimback//EN', 'CALSCALE:GREGORIAN'];
  events.filter((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.date)).forEach((e, i) => {
    const d = e.date.replace(/-/g, ''); const nx = new Date(Date.UTC(+e.date.slice(0, 4), +e.date.slice(5, 7) - 1, +e.date.slice(8, 10) + 1)).toISOString().slice(0, 10).replace(/-/g, '');
    lines.push('BEGIN:VEVENT', `UID:claimback-${d}-${i}@local`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${nx}`, `SUMMARY:${esc(e.title)}`, `DESCRIPTION:${esc(e.note)}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Claim deadline tomorrow', 'TRIGGER:-P1D', 'END:VALARM', 'END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
export const mailtoFor = (subject: string, body: string) => `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.slice(0, 1800))}`;
