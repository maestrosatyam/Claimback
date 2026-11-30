import type { ClaimAssessment, ClaimKind, Jurisdiction } from '../claims/types';
import type { Extracted } from '../claims/extract';
import type { InferenceRecord } from '../core/types';
import { KINDS } from './forms';

export type Img = { bytes: Uint8Array; blob: Blob; url: string; mime: 'image/png' | 'image/jpeg' };
export type Mark = Extracted['status'] | 'prefilled';
export interface Case { id: string; name: string; text: string; img: Img | null; kind: ClaimKind | null; jur: Jurisdiction | null; jurWhy: string; vals: Record<string, string>; marks: Record<string, Mark>; records: InferenceRecord[]; tried: boolean }

export const todayIso = () => new Date().toISOString().slice(0, 10);
export const kindInfo = (k: ClaimKind) => KINDS.find((x) => x.kind === k)!;
export const KIND_EMOJI: Record<ClaimKind, string> = { flight_disruption: '', order_not_delivered: '', faulty_goods: '', withdrawal_14_day: '', unauthorised_charge: '', rail_delay: '', baggage_problem: '', package_holiday: '', subscription_charge: '', general_complaint: '', consumer_forum: '' };
export const money = (n: number, cur: string) => { try { return new Intl.NumberFormat(cur === 'INR' ? 'en-IN' : 'en-GB', { style: 'currency', currency: cur, maximumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n); } catch { return `${n} ${cur}`; } };

/** Earliest dated deadline → days left (negative = overdue). */
export function nextDeadline(a: ClaimAssessment, today = todayIso()): { date: string; label: string; daysLeft: number } | null {
  const ds = a.deadlines.filter((d) => d.date && /^\d{4}-\d{2}-\d{2}$/.test(d.date)).sort((x, y) => x.date!.localeCompare(y.date!));
  const d = ds[0]; if (!d) return null;
  return { date: d.date!, label: d.label, daysLeft: Math.round((Date.parse(d.date! + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86_400_000) };
}
export const prettyDate = (iso: string) => { const d = new Date(iso + 'T00:00:00Z'); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); };

export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Short, tasteful confetti burst on a canvas that removes itself. Skipped for reduced-motion users. */
export function confetti() {
  return; // premium tone: no confetti
  // eslint-disable-next-line no-unreachable
  if (reducedMotion()) return;
  const c = document.createElement('canvas'); c.className = 'confetti'; c.width = innerWidth; c.height = innerHeight; document.body.appendChild(c);
  const g = c.getContext('2d')!; const colors = ['#4f46e5', '#7c3aed', '#ec4899', '#22d3ee', '#fbbf24', '#34d399'];
  const ps = Array.from({ length: 90 }, () => ({ x: innerWidth / 2 + (Math.random() - .5) * 120, y: innerHeight * .38, vx: (Math.random() - .5) * 11, vy: -Math.random() * 11 - 3, s: 5 + Math.random() * 6, r: Math.random() * 6, vr: (Math.random() - .5) * .4, c: colors[Math.floor(Math.random() * colors.length)]! }));
  const t0 = performance.now();
  const tick = (t: number) => { const k = t - t0; g.clearRect(0, 0, c.width, c.height); for (const p of ps) { p.vy += .32; p.x += p.vx; p.y += p.vy; p.r += p.vr; g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; g.globalAlpha = Math.max(0, 1 - k / 1700); g.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * .6); g.restore(); } if (k < 1700) requestAnimationFrame(tick); else c.remove(); };
  requestAnimationFrame(tick);
}
