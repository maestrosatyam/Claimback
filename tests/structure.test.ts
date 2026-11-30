import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));

describe('structural guards', () => {
  it('local.ts only ever requests the on-device mode', () => {
    const s = readFileSync('src/ai/local.ts', 'utf8');
    expect(s).not.toMatch(/prefer_|only_in_cloud|PREFER_|IN_CLOUD|approved/i); expect(s).toContain("'only_on_device'");
  });
  it('the UI reaches cloud-capable calls only through ApproveAndSend → dispatchApproved', () => {
    const ui = readFileSync('src/ui/App.tsx', 'utf8');
    expect([...ui.matchAll(/extractApproved\(|polishApproved\(/g)].length).toBe(2);
    expect([...ui.matchAll(/send=\{\(\{[^}]*\}\) => [^}]*?(extractApproved|polishApproved)\(/g)].length).toBe(2);
    const sheet = readFileSync('src/ui/CloudSheet.tsx', 'utf8'); expect(sheet).toContain('dispatchApproved(');
    expect(readFileSync('src/ai/approved.ts', 'utf8')).not.toMatch(/export async function (?!extractApproved|polishApproved)/);
  });
  it('direct model calls exist ONLY in the opt-in BYO module (off in the default build)', () => {
    const byo = readFileSync('src/ai/byo.ts', 'utf8'); expect(byo).toContain('VITE_ENABLE_BYO'); expect(readFileSync('vite.config.ts', 'utf8')).toContain("process.env.VITE_ENABLE_BYO === 'false'");
    expect(readFileSync('.env.example', 'utf8')).not.toMatch(/^VITE_ENABLE_BYO=true/m);
  });
  it('no direct Gemini REST, unrelated model hosts, external CDN/font, analytics', () => {
    for (const f of [...walk('src'), 'index.html', ...walk('public')].filter((x) => /\.(ts|tsx|html|js|css)$/.test(x) && !x.endsWith('byo.ts') && !x.endsWith('Byo.tsx'))) expect(readFileSync(f, 'utf8'), f).not.toMatch(/generativelanguage\.googleapis\.com|fonts\.googleapis|cdn\.|googletagmanager|firebase\/analytics/);
    for (const f of walk('src').filter((x) => !x.endsWith('probe.ts'))) expect(readFileSync(f, 'utf8'), f).not.toMatch(/sendBeacon/); // probe.ts only wraps it to COUNT requests
  });
  it('no secrets or debug tokens in sources', () => { for (const f of walk('src')) expect(readFileSync(f, 'utf8'), f).not.toMatch(/AIza[0-9A-Za-z_-]{30,}|private_key|-----BEGIN/); });
  it('document content is never rendered as HTML or a link; the only anchors come from the sources table', () => {
    const ui = readFileSync('src/ui/App.tsx', 'utf8') + readFileSync('src/ui/views.tsx', 'utf8');
    expect(ui).not.toMatch(/dangerouslySetInnerHTML|innerHTML|window\.open|location\.href\s*=/);
    const hrefs = [...ui.matchAll(/<a [^>]*href=\{([^}]+\)?)\}/g)].map((m) => m[1]!);
    expect(hrefs.length).toBeGreaterThan(0); for (const h of hrefs) expect(['s.url', 'src.url', 'r.url'].includes(h) || h.startsWith('mailtoFor(')).toBe(true);
  });
  it('model output never supplies amounts: engines take only form values', () => {
    expect(readFileSync('src/claims/extract.ts', 'utf8')).not.toMatch(/assess|estimate/);
    expect(readFileSync('src/ai/approved.ts', 'utf8')).not.toMatch(/assess(Flight|Order|Faulty|Withdrawal|Charge)/);
  });
});
