import { useEffect, useMemo, useRef, useState } from 'react';
import type { ApprovedPayload, CloudGrant, ImageManifest } from '../core/types';
import type { GrantStore } from '../core/grants';
import { issueGrant } from '../core/grants';
import { dispatchApproved, type DispatchOutcome } from '../core/dispatch';
import { canonicalString } from '../core/canonical';
import { maskText, suggestMasks } from '../core/payload';
import { cps } from '../core/evidence';
import { flattenRedacted, type Box } from './imageRedact';

export function PayloadPreview({ payload, blobUrl }: { payload: ApprovedPayload; blobUrl?: string }) {
  return (<div>
    <p><strong>This is exactly what would be sent to Google (Gemini, through Firebase AI Logic):</strong></p>
    {blobUrl && <img alt="Redacted image that would be sent" src={blobUrl} style={{ maxWidth: '100%', border: '1px solid #ccc' }} />}
    {payload.approved_text && <blockquote className="quote" style={{ whiteSpace: 'pre-wrap' }}>{payload.approved_text}</blockquote>}
    <details><summary>Technical details (what is bound to your approval)</summary><pre tabIndex={0} aria-label="Exact payload">{canonicalString(payload)}</pre></details>
  </div>);
}

export const newGrantId = () => 'grant_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);

interface Common { store: GrantStore; quota: { used: number }; online: boolean; onClose: () => void; blockedText: (b: string) => string }

/** Step 1 of any cloud use: build the reviewed payload, show it verbatim, approve (one use, 5 minutes), send through the dispatch gate. */
export function ApproveAndSend<T>(p: Common & { payload: ApprovedPayload | null; blob: Uint8Array | null; blobUrl?: string; purpose: CloudGrant['purpose']; mode: CloudGrant['allowed_mode']; send: (a: { payload: ApprovedPayload; blob: Uint8Array | null; signal: AbortSignal }) => Promise<T>; onResult: (v: T) => void; onError: (e: unknown) => void; label: string }) {
  const [state, setState] = useState('');
  const [working, setWorking] = useState(false);
  /** One click = approval of exactly the content shown above: a one-use, 5-minute grant is issued, bound to its hash, then claimed atomically at dispatch. */
  async function approveAndSend() {
    if (!p.payload || working) return;
    if (!p.online) { setState('You appear to be offline. Reconnect and try again — nothing was queued.'); return; }
    setWorking(true); setState('Sending what you approved…');
    try {
      const grant = await issueGrant(p.payload, p.purpose, new Date(), newGrantId());
      await p.store.put(grant);
      const out: DispatchOutcome<T> = await dispatchApproved({ store: p.store, grantId: grant.grant_id, payload: p.payload, blob: p.blob, purpose: p.purpose, mode: p.mode, now: new Date(), quota: p.quota, send: p.send });
      if (!out.sent) setState(p.blockedText(out.blocked));
      else if (!out.ok) { setState((out.error as Error | undefined)?.name === 'PolishRejected' ? '' : 'The cloud step did not finish. It may or may not have been received; nothing is retried automatically.'); p.onError(out.error); }
      else { setState('Done.'); p.onResult(out.value); }
    } finally { setWorking(false); }
  }
  return (<>
    {p.payload && <PayloadPreview payload={p.payload} blobUrl={p.blobUrl} />}
    <div className="row">
      <button className="primary" disabled={!p.payload || working} onClick={() => void approveAndSend()}>{p.label}</button>
      <button onClick={p.onClose}>Cancel</button>
    </div>
    <p className="mute">Clicking sends only the content above, once. It is approved for 5 minutes at most and cannot be reused.</p>
    <p role="status" className="mute">{state}</p>
  </>);
}

/** Text review: user sees suggested masks (email, phone, long numbers, booking refs), can toggle, and edit the copy freely. */
export function TextReview({ original, value, onChange }: { original: string; value: string; onChange: (s: string) => void }) {
  const sugg = useMemo(() => suggestMasks(original), [original]);
  const [on, setOn] = useState<boolean[]>(() => sugg.map(() => true));
  useEffect(() => { onChange(maskText(original, sugg.filter((_, i) => on[i]))); }, [on, sugg, original]); // eslint-disable-line
  return (<div>
    <p className="mute">Suggested things to hide (names and addresses are NOT detected — remove them yourself below):</p>
    {sugg.length === 0 && <p className="mute">No obvious numbers or emails found.</p>}
    {sugg.map((s, i) => <label className="opt" key={i}><input type="checkbox" checked={on[i] ?? false} onChange={() => setOn(on.map((x, j) => (j === i ? !x : x)))} />Hide {s.label}: <code>{cps(original).slice(s.start, s.end).join('')}</code></label>)}
    <label htmlFor="rev" className="mute">This copy is what would be sent — not your original. Edit anything.</label>
    <textarea id="rev" value={value} onChange={(e) => onChange(e.target.value)} />
  </div>);
}

export function ImageRedactor({ source, onReady }: { source: { blob: Blob; url: string }; onReady: (r: { bytes: Uint8Array; url: string; manifest: ImageManifest } | null) => void }) {
  const cv = useRef<HTMLCanvasElement>(null); const imgEl = useRef<HTMLImageElement | null>(null); const drag = useRef<{ x: number; y: number } | null>(null);
  const [boxes, setBoxes] = useState<Box[]>([]); const [made, setMade] = useState<string | null>(null);
  function draw(extra?: Box) { const c = cv.current, im = imgEl.current; if (!c || !im) return; c.width = im.naturalWidth; c.height = im.naturalHeight; const g = c.getContext('2d')!; g.drawImage(im, 0, 0); g.fillStyle = 'rgba(0,0,0,.85)'; [...boxes, ...(extra ? [extra] : [])].forEach((b) => g.fillRect(b.x, b.y, b.w, b.h)); }
  useEffect(() => { const im = new Image(); im.onload = () => { imgEl.current = im; draw(); }; im.src = source.url; }, []); // eslint-disable-line
  useEffect(() => { draw(); onReady(null); setMade(null); }, [boxes]); // eslint-disable-line
  const pt = (e: React.PointerEvent) => { const r = cv.current!.getBoundingClientRect(); return { x: ((e.clientX - r.left) * cv.current!.width) / r.width, y: ((e.clientY - r.top) * cv.current!.height) / r.height }; };
  const rect = (a: { x: number; y: number }, b: { x: number; y: number }): Box => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
  return (<div>
    <p className="mute">Drag over names, booking references, card numbers or addresses to black them out. Masks are burned into a new image before anything is sent.</p>
    <canvas ref={cv} className="redact" aria-label="Screenshot redaction area" onPointerDown={(e) => { drag.current = pt(e); cv.current!.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (drag.current) draw(rect(drag.current, pt(e))); }} onPointerUp={(e) => { if (!drag.current) return; const b = rect(drag.current, pt(e)); drag.current = null; if (b.w > 4 && b.h > 4) setBoxes([...boxes, b]); }} />
    <div className="row"><button onClick={() => setBoxes([])}>Undo masks</button><button onClick={async () => { const f = await flattenRedacted(source.blob, boxes); const url = URL.createObjectURL(new Blob([f.bytes as BlobPart], { type: 'image/png' })); setMade(url); onReady({ ...f, url }); }}>Create redacted copy</button></div>
    {made && <p className="mute">Redacted copy ready; metadata removed.</p>}
  </div>);
}
