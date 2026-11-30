/** Local-only parsing of dropped files into plain text. Nothing is uploaded; HTML is parsed inertly (no scripts run, nothing fetched). */
export interface Piece { name: string; text: string }

export function decodeQuotedPrintable(s: string): string {
  return s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,head,noscript').forEach((n) => n.remove());
  return (doc.body?.textContent ?? '').replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s*\n\s*\n+/g, '\n\n').trim();
}
/** Very small .eml reader: Subject/Date headers + the first text part. Attachments are ignored. */
export function emlToText(raw: string): string {
  const [head = '', ...rest] = raw.split(/\r?\n\r?\n/);
  const body = rest.join('\n\n');
  const h = (n: string) => new RegExp(`^${n}:\\s*(.*(?:\\r?\\n[ \\t].*)*)`, 'im').exec(head)?.[1]?.replace(/\r?\n[ \t]+/g, ' ') ?? '';
  const encoded = /quoted-printable/i.test(head + body.slice(0, 600));
  const mt = /boundary="?([^";\r\n]+)"?/i.exec(head);
  let text = body;
  if (mt) {
    const parts = body.split('--' + mt[1]);
    const pick = parts.find((p) => /content-type:\s*text\/plain/i.test(p)) ?? parts.find((p) => /content-type:\s*text\/html/i.test(p)) ?? '';
    const [ph = '', ...pb] = pick.split(/\r?\n\r?\n/);
    text = pb.join('\n\n'); if (/text\/html/i.test(ph)) text = htmlToText(text);
    if (/quoted-printable/i.test(ph)) text = decodeQuotedPrintable(text);
  } else {
    if (/text\/html/i.test(head)) text = htmlToText(text);
    if (encoded) text = decodeQuotedPrintable(text);
  }
  return `Subject: ${h('Subject')}\nDate: ${h('Date')}\n\n${text.trim()}`;
}
export function splitMbox(raw: string): string[] {
  return raw.split(/^From .*$/m).map((s) => s.trim()).filter(Boolean);
}
export class UnsupportedFile extends Error {}
export async function filePieces(f: File): Promise<Piece[]> {
  const n = f.name.toLowerCase();
  if (f.size > 20 * 1024 * 1024) return [];
  if (/\.(png|jpe?g)$/.test(n) || /^image\/(png|jpeg)$/.test(f.type)) return [];
  const head = new Uint8Array(await f.slice(0, 8).arrayBuffer());
  if (head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46) throw new UnsupportedFile(`${f.name}: PDFs can’t be read yet. Open it and paste the text, or take a screenshot (PNG/JPEG).`);
  const t = await f.text();
  if (t.includes('\u0000') || /^PK\u0003\u0004/.test(t)) throw new UnsupportedFile(`${f.name}: this looks like a binary file (not text). Paste the text or use a screenshot.`);
  if (n.endsWith('.mbox')) return splitMbox(t).map((m, i) => ({ name: `${f.name} #${i + 1}`, text: emlToText(m) }));
  if (n.endsWith('.eml')) return [{ name: f.name, text: emlToText(t) }];
  if (/\.html?$/.test(n)) return [{ name: f.name, text: htmlToText(t) }];
  return [{ name: f.name, text: t }];
}
