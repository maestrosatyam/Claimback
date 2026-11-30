interface Span { start: number; end: number; quote: string }

export const cps = (s: string): string[] => Array.from(s);
export const cpLength = (s: string): number => cps(s).length;

/** Exact slice by Unicode code points. */
export function sliceCp(source: string, start: number, end: number): string {
  return cps(source).slice(start, end).join('');
}

export function verifySpan(source: string, ev: Span): boolean {
  if (!Number.isSafeInteger(ev.start) || !Number.isSafeInteger(ev.end)) return false;
  if (ev.start < 0 || ev.end <= ev.start || ev.end > cpLength(source)) return false;
  return sliceCp(source, ev.start, ev.end) === ev.quote;
}

/**
 * Locate an exact quote in the source. Offsets from the model are never trusted;
 * the app derives them. Returns null when the quote does not occur verbatim
 * (no fuzzy matching: a paraphrase is not evidence).
 * When several occurrences exist the first one is used and `ambiguous` is set.
 */
export function locateQuote(source: string, quote: string): { start: number; end: number; ambiguous: boolean } | null {
  if (!quote) return null;
  const i = source.indexOf(quote);
  if (i < 0) return null;
  const start = cpLength(source.slice(0, i));
  const end = start + cpLength(quote);
  return { start, end, ambiguous: source.indexOf(quote, i + 1) >= 0 };
}
