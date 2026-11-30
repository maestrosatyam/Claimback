import { LIMITS } from './types';
import { cpLength } from './evidence';

export type InputCheck = { ok: true } | { ok: false; reason: string };

export function checkText(text: string, max: number = LIMITS.maxIntakeCodePoints): InputCheck {
  if (text.trim().length === 0) return { ok: false, reason: 'Paste or type a message first.' };
  const n = cpLength(text);
  if (n > max) return { ok: false, reason: `This is ${n} characters; the limit is ${max}. Please select the relevant part yourself — nothing is shortened automatically.` };
  return { ok: true };
}

export interface ImageHeader { mime: 'image/png' | 'image/jpeg'; width: number; height: number }

/** Parse real PNG/JPEG headers (no trust in file extension or declared MIME). */
export function sniffImage(b: Uint8Array): ImageHeader | null {
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (dv.getUint32(12) !== 0x49484452) return null;
    return { mime: 'image/png', width: dv.getUint32(16), height: dv.getUint32(20) };
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1]!;
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      const len = (b[i + 2]! << 8) | b[i + 3]!;
      if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { mime: 'image/jpeg', height: (b[i + 5]! << 8) | b[i + 6]!, width: (b[i + 7]! << 8) | b[i + 8]! };
      }
      i += 2 + len;
    }
  }
  return null;
}

export function checkImage(bytes: Uint8Array): InputCheck & { header?: ImageHeader } {
  if (bytes.length > LIMITS.maxImageBytes) return { ok: false, reason: `Image is larger than ${LIMITS.maxImageBytes / 1048576} MB.` };
  const h = sniffImage(bytes);
  if (!h) return { ok: false, reason: 'Only PNG or JPEG screenshots are supported.' };
  if (h.width < 1 || h.height < 1 || h.width * h.height > LIMITS.maxImagePixels) return { ok: false, reason: 'Image dimensions are outside the supported range.' };
  return { ok: true, header: h };
}

const HOT = /(\d{1,4}[-/. ]\d{1,2}[-/. ]\d{1,4}|\b\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*|[€£$₹]|\b(?:EUR|GBP|USD|INR)\b|\b(?:delay\w*|cancel\w*|refund\w*|order|flight|train|total|paid|charged|delivered|statement|booking|ticket|baggage|luggage|late|minutes|hours)\b)/gi;
/** Picks the most relevant lines (dates, amounts, key words) up to `max` code points, in original order. The caller must SHOW this to the user — never send it silently. */
export function relevantWindow(text: string, max: number): string {
  if (cpLength(text) <= max) return text;
  const lines = text.split(/\r?\n/).map((l, i) => ({ l: l.trim(), i })).filter((x) => x.l);
  const scored = lines.map((x) => ({ ...x, s: (x.l.match(HOT) ?? []).length })).sort((a, b) => b.s - a.s || a.i - b.i);
  const keep: typeof scored = []; let n = 0;
  for (const x of scored) { const c = cpLength(x.l) + 1; if (n + c > max) continue; keep.push(x); n += c; }
  return keep.sort((a, b) => a.i - b.i).map((x) => x.l).join('\n');
}
