import { useEffect, useRef, useState } from 'react';
import type { ClaimAssessment, Jurisdiction } from '../claims/types';
import { sourceFor } from '../claims/sources';
import { icsFor, mailtoFor } from '../claims/ics';
import { NEXT_STEPS, helpRoutes } from '../claims/help';
import type { Tone } from '../claims/draft';
import type { SavedCase } from '../core/cases';
import { nextDue } from '../core/cases';
import { FIELDS, isCore, type Field } from './forms';
import { KIND_EMOJI, confetti, kindInfo, money, nextDeadline, prettyDate, reducedMotion, todayIso, type Case } from './util';
import { makeExamples } from './examples';

export function download(name: string, t: string, type = 'text/plain') { const u = URL.createObjectURL(new Blob([t], { type })); const a = document.createElement('a'); a.href = u; a.download = name; a.click(); URL.revokeObjectURL(u); }

export function TopBar(p: { aiPlan: string; onHome: () => void; onSetup: () => void; showHome: boolean }) {
  const on = p.aiPlan === 'ready'; const wait = p.aiPlan === 'checking';
  const label = on ? 'On-device AI is on' : wait ? 'Checking on-device AI' : p.aiPlan === 'download' || p.aiPlan === 'downloading' ? 'On-device AI is off: finish setup' : 'On-device AI is off: set up';
  return (<div className="topbar">
    <button className="ghost wordmark" onClick={p.onHome}>Claimback</button>
    <span className="spacer" />
    <button className="ghost toplink status" onClick={p.onSetup} aria-haspopup="dialog" title="Private, on-device AI reading"><span className={'dot ' + (on ? 'on' : wait ? 'wait' : 'off')} aria-hidden />{label}</button>
  </div>);
}

/** Overlay for settings: opens above the page (never pushes content), closes with Esc, the Close button or a click outside. */
export function Drawer(p: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null; ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') p.onClose(); };
    document.addEventListener('keydown', onKey); document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; prev?.focus(); };
  }, []);
  return (<div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) p.onClose(); }}>
    <div className="drawer" role="dialog" aria-modal="true" aria-label={p.title} ref={ref} tabIndex={-1}>
      <div className="drawerhead"><h2>{p.title}</h2><button className="ghost" onClick={p.onClose}>Close</button></div>
      {p.children}
    </div>
  </div>);
}

const Arrow = () => <svg className="arr" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M2 8h12M9 3l5 5-5 5" /></svg>;

export function Hero(p: { drag: boolean; onText: (n: string, t: string) => void; onFiles: (f: File[]) => void | Promise<void>; error: string | null }) {
  const [t, setT] = useState('');
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return (<div className="home">
    <section className="hero" aria-labelledby="h1">
      <p className="kicker">Consumer refunds</p>
      <h1 id="h1">Something went wrong with an order, a flight or a charge.</h1>
      <p className="lede">Paste the email or receipt. We tell you what you may be owed and write the message.</p>
    </section>
    <section className={'drop' + (p.drag ? ' over' : '')} aria-label="Add your document">
      <textarea aria-label="Paste an email, receipt or notice here" placeholder={coarse ? 'Paste the email or receipt here.' : 'Paste the email or receipt here. You can also press Ctrl+V anywhere, or drop a file.'} value={t} onChange={(e) => setT(e.target.value)} spellCheck={false} />
      <div className="dropbar">
        <button className="primary big" disabled={!t.trim()} onClick={() => p.onText('Pasted text', t)} style={{ flex: '1 1 160px' }}>Check my claim</button>
        <label className="btn" htmlFor="files" style={{ flex: '1 1 130px' }}>Add a file</label>
        <input id="files" type="file" multiple accept="image/png,image/jpeg,.txt,.eml,.html,.htm,.mbox,.csv,text/*" className="sr" onChange={(e) => void p.onFiles([...(e.target.files ?? [])])} />
      </div>
    </section>
    {p.error && <p role="alert" className="boundary" style={{ background: 'var(--bad-soft)' }}>{p.error}</p>}
    <section className="try" aria-label="Examples"><h2 className="kicker tryh">Common situations</h2>
      <div className="chips">{makeExamples().map((e) => <button key={e.label} className="ex" onClick={() => p.onText(e.label, e.text)}><span>{e.label}</span><Arrow /></button>)}</div>
    </section>
    <p className="trust">Private by default. Nothing leaves your device unless you approve it.</p>
  </div>);
}

function FieldControl({ f, c, onSet }: { f: Field; c: Case; onSet: (k: string, v: string) => void }) {
  const v = c.vals[f.key] ?? ''; const id = `f_${c.id}_${f.key}`;
  return (<div className="field"><label htmlFor={id}>{f.label}</label>
    {f.type === 'yn' ? <div className="seg" role="group" aria-label={f.label}>{[['yes', 'Yes'], ['no', 'No']].map(([val, l]) => <button key={val} className={v === val ? 'on' : ''} aria-pressed={v === val} onClick={() => onSet(f.key, v === val ? '' : val!)}>{l}</button>)}</div>
      : f.type === 'select' ? <select id={id} value={v} onChange={(e) => onSet(f.key, e.target.value)}>{f.options!.map(([val, l]) => <option key={val} value={val}>{l}</option>)}</select>
      : <input id={id} type={f.type === 'date' ? 'date' : 'text'} inputMode={f.type === 'number' ? 'decimal' : undefined} value={v} onChange={(e) => onSet(f.key, e.target.value)} />}
    {f.help && <span className="mute">{f.help}</span>}
  </div>);
}

/** One question at a time, big tap targets — like a chat, not a form. */
export function QuestionCard({ c, onSet }: { c: Case; onSet: (k: string, v: string) => void }) {
  const all = { ...c.vals, jurisdiction: c.jur! };
  const visible = FIELDS[c.kind!].filter((f) => !f.showIf || f.showIf(all));
  const open = visible.filter((f) => isCore(f, all) && !c.vals[f.key]);
  const total = visible.filter((f) => isCore(f, all)).length; const done = total - open.length;
  const f = open[0]; const [draft, setDraft] = useState('');
  useEffect(() => setDraft(''), [f?.key]);
  if (!f) return null;
  const commit = (v: string) => { if (v.trim()) onSet(f.key, v.trim()); };
  return (<section className="card q" aria-labelledby="qq" key={f.key}>
    <div className="qbar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={`Question ${done + 1} of ${total}`}><i style={{ transform: `scaleX(${(done + 1) / (total + 1)})` }} /></div>
    <div className="qn">Question {done + 1} of {total}</div>
    <h2 id="qq">{f.label.replace(/\s*\(.*\)\s*$/, '')}</h2>
    {/\(.*\)\s*$/.test(f.label) && <p className="mute qhint">{/\((.*)\)\s*$/.exec(f.label)![1]}</p>}
    {f.type === 'yn' && <div className="answers"><button onClick={() => onSet(f.key, 'yes')}>Yes</button><button onClick={() => onSet(f.key, 'no')}>No</button></div>}
    {f.type === 'select' && <div className="answers">{f.options!.filter(([v]) => v).map(([v, l]) => <button key={v} onClick={() => onSet(f.key, v)}>{l}</button>)}</div>}
    {(f.type === 'date' || f.type === 'number' || f.type === 'text') && (<div className="row" style={{ justifyContent: 'center' }}>
      <input type={f.type === 'date' ? 'date' : 'text'} inputMode={f.type === 'number' ? 'decimal' : undefined} value={draft} autoFocus onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') commit(draft); }} aria-label={f.label} style={{ maxWidth: 320 }} />
      <button className="primary" disabled={!draft.trim()} onClick={() => commit(draft)}>Continue</button></div>)}
    {f.help && <p className="mute">{f.help}</p>}
  </section>);
}

export function FactsRow({ c, onEdit }: { c: Case; onEdit: () => void }) {
  const all = { ...c.vals, jurisdiction: c.jur! };
  const known = FIELDS[c.kind!].filter((f) => isCore(f, all) && c.vals[f.key] && (!f.showIf || f.showIf(all)));
  if (!known.length) return null;
  const lab = (f: Field, v: string) => f.options?.find((o) => o[0] === v)?.[1] ?? (v === 'yes' ? 'Yes' : v === 'no' ? 'No' : v);
  return (<div className="facts" aria-label="What we understood">{known.map((f) => <button key={f.key} className="fact ghost" style={{ minHeight: 0, padding: '6px 12px', border: 0 }} onClick={onEdit} title="Edit"> {f.label.replace(/\s*\(.*\)/, '').replace(/\?$/, '')}: <b>{lab(f, c.vals[f.key]!)}</b></button>)}</div>);
}

function CountUp({ value, cur }: { value: number; cur: string }) {
  const [v, setV] = useState(reducedMotion() ? value : 0);
  useEffect(() => { if (reducedMotion()) { setV(value); return; } const t0 = performance.now(); let raf = 0; const tick = (t: number) => { const k = Math.min(1, (t - t0) / 900); setV(value * (1 - Math.pow(1 - k, 3))); if (k < 1) raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf); }, [value]);
  return <span aria-label={money(value, cur)}>{money(Number.isInteger(value) ? Math.round(v) : Math.round(v * 100) / 100, cur)}</span>;
}

const HEAD: Record<ClaimAssessment['state'], [string, string]> = {
  may_qualify: ['', 'You may be owed'], needs_more_information: ['', 'One more detail'], does_not_appear_to_qualify: ['', 'This does not appear to be claimable'], outside_scope: ['', 'We cannot assess this one'], depends_on_policy: ['', 'This depends on the company’s policy'],
};

export function ResultHero(p: { a: ClaimAssessment; readBy: string; caseId: string; onWrite: () => void }) {
  const { a } = p; const fired = useRef<string>('');
  const [emoji, headline0] = HEAD[a.state]; const liability = a.estimate?.kind === 'max_liability';
  const headline = liability ? 'Your likely exposure' : a.state === 'may_qualify' && !a.estimate ? 'You may be owed' : headline0;
  useEffect(() => { if (a.state === 'may_qualify' && a.estimate && !liability && a.estimate.amount > 0 && fired.current !== p.caseId) { fired.current = p.caseId; confetti(); } }, [a.state, a.estimate, liability, p.caseId]);
  const dl = nextDeadline(a); const dlClass = dl && dl.daysLeft < 0 ? 'late' : dl && dl.daysLeft <= 7 ? 'soon' : '';
  return (<section className={'card res ' + (a.state === 'may_qualify' ? 'good' : '')} aria-labelledby="res">
    <p className="kicker">{a.estimate ? (liability ? 'Estimated exposure' : 'Estimated recovery') : 'Assessment'}</p>
    <h1 id="res">{headline}</h1>
    {a.estimate && (liability ? (a.estimate.amount === 0 ? <div className="amount" style={{ fontSize: '2.2rem' }}>Nothing</div> : <div className="amount"><CountUp value={a.estimate.amount} cur={a.estimate.currency} /></div>) : <div className="amount"><CountUp value={a.estimate.amount} cur={a.estimate.currency} /></div>)}
    {a.estimate && <p className="sub">{liability ? (a.estimate.amount === 0 ? 'You should owe nothing. ' : 'The most you could be asked to bear. ') : ''}{a.estimate.note}</p>}
    {dl && <div className={'dl ' + dlClass} title={dl.label}> {dl.daysLeft < 0 ? `${-dl.daysLeft} days overdue` : dl.daysLeft === 0 ? 'Due today' : `${dl.daysLeft} days left`} · {prettyDate(dl.date)}</div>}
    {!a.estimate && a.reasons[0] && <p className="sub">{a.reasons[0].text.split(/(?<=[.!?])\s/)[0]}</p>}
    {a.missing.length > 0 && a.state !== 'needs_more_information' && <p className="sub">Still needed: {a.missing.join(' · ')}</p>}
    {a.state !== 'needs_more_information' && <div className="cta"><button className="primary big" onClick={p.onWrite}>Write the message</button></div>}
    <details className="whyd"><summary>Why we think so</summary>
      <div className="why">{a.reasons.slice(0, 2).map((r, i) => { const src = sourceFor(r.ruleId); return <div key={i}>{r.text}{src && <><br /><a className="src" href={src.url} target="_blank" rel="noreferrer noopener"> {src.title}</a></>}</div>; })}</div>
    </details>
    <p className="mute readby"> {p.readBy}</p>
  </section>);
}

export function MessageCard(p: { a: ClaimAssessment; jur: Jurisdiction | null; c: Case; draft: string; tone: Tone; profile: { name: string; contact: string }; remember: boolean; onProfile: (n: string, ct: string) => void; onRemember: (b: boolean) => void; onForget: () => void; onVal: (k: string, v: string) => void; onTone: (t: Tone) => void; onDraft: (t: string) => void; onRegen: () => void; edited: boolean; onPolish: () => void; extraProviders?: React.ReactNode; onCopied: () => void; savedAlready: boolean; onSave: (sent: boolean) => void }) {
  const { a, c } = p; 
  const detailFields: { key: string; label: string; show: boolean }[] = [
    { key: 'merchant', label: 'Company', show: true }, { key: 'reference', label: 'Booking / order reference', show: true },
    { key: 'item', label: 'What you bought', show: ['order_not_delivered', 'faulty_goods', 'withdrawal_14_day'].includes(a.kind) },
    { key: 'fault', label: 'What is wrong with it', show: a.kind === 'faulty_goods' }, { key: 'reportNo', label: 'Airline report number', show: a.kind === 'baggage_problem' },
    { key: 'cancelledOn', label: 'Date you cancelled', show: a.kind === 'subscription_charge' && c.vals.cancelledBefore === 'yes' },
  ];
  const [open, setOpen] = useState(() => detailFields.some((d) => d.show && (d.key === 'merchant' || d.key === 'reference') && !c.vals[d.key]));
  return (<section className="card msg" aria-labelledby="mh" id="msg">
    <div className="row"><h2 id="mh">The letter</h2><span className="spacer" /><div className="seg" role="group" aria-label="Tone">{(['neutral', 'firm'] as Tone[]).map((t) => <button key={t} className={p.tone === t ? 'on' : ''} aria-pressed={p.tone === t} onClick={() => p.onTone(t)}>{t === 'neutral' ? 'Polite' : 'Firm'}</button>)}</div></div>
    <div className="signas">
      <div className="field" style={{ margin: 0 }}><label htmlFor="sn">Your name</label><input id="sn" autoComplete="name" value={p.profile.name} placeholder="So we can sign it" onChange={(e) => p.onProfile(e.target.value, p.profile.contact)} /></div>
      <div className="field" style={{ margin: 0 }}><label htmlFor="sc">Email or phone</label><input id="sc" autoComplete="email" value={p.profile.contact} placeholder="So they can reply" onChange={(e) => p.onProfile(p.profile.name, e.target.value)} /></div>
    </div>
    <label className="opt mute" style={{ fontWeight: 500 }}><input type="checkbox" checked={p.remember} onChange={(e) => p.onRemember(e.target.checked)} />Remember these on this device so I never retype them {(p.profile.name || p.profile.contact) && <button className="ghost" style={{ minHeight: 0, padding: '0 6px', display: 'inline' }} onClick={p.onForget}>Forget</button>}</label>
    <details open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}><summary>Company, reference and other details{detailFields.filter((d) => d.show && c.vals[d.key]).length > 0 ? ` · ${detailFields.filter((d) => d.show && c.vals[d.key]).length} filled in` : ''}</summary>
      <div className="signas">{detailFields.filter((d) => d.show).map((d) => <div className="field" style={{ margin: 0 }} key={d.key}><label htmlFor={'d_' + d.key}>{d.label}</label><input id={'d_' + d.key} value={c.vals[d.key] ?? ''} onChange={(e) => p.onVal(d.key, e.target.value)} /></div>)}</div></details>
    <textarea aria-label="Draft message" value={p.draft} onChange={(e) => p.onDraft(e.target.value)} />
    {p.edited && <p className="mute">You edited this message. <button className="ghost" style={{ minHeight: 0, padding: '0 6px', display: 'inline' }} onClick={p.onRegen}>Rebuild from the details above</button></p>}
    <div className="actions">
      <button className="primary grow" onClick={() => { void navigator.clipboard?.writeText(p.draft); p.onCopied(); }}>Copy</button>
      <a className="btn" href={mailtoFor('Claim', p.draft)}>Email</a>
      {a.deadlines.some((d) => d.date && /^\d{4}-/.test(d.date)) && <button onClick={() => download('claimback-deadlines.ics', icsFor(a.deadlines.filter((d) => d.date && /^\d{4}-/.test(d.date)).map((d) => ({ date: d.date!, title: `Claimback: ${d.label}`, note: d.note }))), 'text/calendar')}>Calendar</button>}
      <button onClick={p.onPolish}>Rephrase</button>
    </div>
    {p.extraProviders}
    <details><summary>What happens next, and where to go if they say no</summary>
      <ol>{NEXT_STEPS.map((x) => <li key={x}>{x}</li>)}</ol>
      <ul>{helpRoutes(p.jur, a).map((r) => <li key={r.url}><a href={r.url} target="_blank" rel="noreferrer noopener">{r.label}</a> <span className="mute">{r.note}</span></li>)}</ul>
      <div className="row"><button onClick={() => p.onSave(false)}>{p.savedAlready ? 'Update saved claim' : ' Save this claim'}</button><button onClick={() => p.onSave(true)}>{a.kind === 'consumer_forum' ? ' I filed it — track next steps' : ' I sent it — remind me to follow up'}</button></div>
      <p className="mute">Saved on this device only: the facts you confirmed, your message and dates — never the document.</p></details>
    <details><summary>Why we think so, and what to gather</summary>
      <ul>{a.reasons.slice(2).map((r, i) => { const s = sourceFor(r.ruleId); return <li key={i}>{r.text}{s && <> <a href={s.url} target="_blank" rel="noreferrer noopener">{s.title}</a> <span className="mute">(reviewed {s.reviewed}{s.note ? '; ' + s.note : ''})</span></>}</li>; })}</ul>
      {a.facts.length > 0 && <p className="mute">{a.facts.map((f) => `${f.label}: ${f.value}`).join(' · ')}</p>}
      {a.evidenceToGather.length > 0 && <><h3>Gather this</h3><ul>{a.evidenceToGather.map((e) => <li key={e}>{e}</li>)}</ul></>}
      <p className="boundary">An estimate from published rules — not legal advice, and not a prediction of what a company or court will decide. Rules change; check the sources.</p></details>
  </section>);
}

export function AllDetails({ c, onSet }: { c: Case; onSet: (k: string, v: string) => void }) {
  return (<details className="card flat"><summary>Edit your answers ({FIELDS[c.kind!].length})</summary>{FIELDS[c.kind!].filter((f) => !f.showIf || f.showIf({ ...c.vals, jurisdiction: c.jur! })).map((f) => <FieldControl key={f.key} f={f} c={c} onSet={onSet} />)}</details>);
}

export function MyClaims(p: { saved: SavedCase[]; onOpen: (c: SavedCase) => void; onSentToday: (c: SavedCase) => void; onToggle: (c: SavedCase, mid: string) => void; onDelete: (c: SavedCase) => void; onClear: () => void }) {
  const today = todayIso();
  const sorted = [...p.saved].sort((a, b) => (nextDue(a, today)?.date ?? '9999').localeCompare(nextDue(b, today)?.date ?? '9999'));
  return (<section aria-labelledby="mc" style={{ marginTop: 6 }}><h2 id="mc" style={{ margin: '10px 2px' }}>Your claims</h2>
    <ul className="tiles">{sorted.map((c) => { const n = nextDue(c, today); const cls = n && n.daysLeft < 0 ? 'bad' : n && n.daysLeft <= 7 ? 'warn' : 'good';
      return (<li key={c.id} className="claimcard"><div className="row"><strong style={{ flex: 1 }}>{c.title}</strong>{n ? <span className={'pill ' + cls}>{n.daysLeft < 0 ? `${-n.daysLeft}d overdue` : n.daysLeft === 0 ? 'today' : `${n.daysLeft}d left`}</span> : <span className="pill">{c.sentOn ? 'waiting' : 'not sent'}</span>}</div>
        <p className="mute">{n ? `${n.label} (${n.date})` : c.sentOn ? 'Nothing due' : 'Not marked as sent yet'}</p>
        <details><summary>Checklist</summary><ul style={{ listStyle: 'none', padding: 0 }}>{c.milestones.map((m) => <li key={m.id}><label className="opt"><input type="checkbox" checked={m.done} onChange={() => p.onToggle(c, m.id)} />{m.label}{m.date ? ` — ${m.date}` : ''}</label></li>)}</ul></details>
        <div className="row"><button onClick={() => p.onOpen(c)}>Open</button>{!c.sentOn && <button onClick={() => p.onSentToday(c)}>I sent it today</button>}{c.milestones.some((m) => m.date && !m.done) && <button onClick={() => download('claimback-followups.ics', icsFor(c.milestones.filter((m) => m.date && !m.done).map((m) => ({ date: m.date!, title: `Claimback: ${m.label}`, note: c.title }))), 'text/calendar')}>Calendar</button>}<button className="ghost" onClick={() => p.onDelete(c)}>Delete</button></div></li>); })}</ul>
    <button className="ghost" onClick={p.onClear}>Delete all saved claims</button></section>);
}

export function Sweep({ rows, onOpen, onAdd }: { rows: { c: Case; a: ClaimAssessment | null }[]; onOpen: (id: string) => void; onAdd: () => void }) {
  const rank = (r: (typeof rows)[number]) => (r.a?.state === 'may_qualify' ? 0 : r.a?.state === 'needs_more_information' ? 1 : r.c.kind ? 2 : 3);
  const sorted = [...rows].sort((x, y) => rank(x) - rank(y)); const hits = rows.filter((r) => r.a?.state === 'may_qualify').length;
  return (<section className="card" aria-labelledby="sw"><div className="ico" style={{ fontSize: '2.2rem', textAlign: 'center' }}>{hits ? '' : ''}</div>
    <h2 id="sw" style={{ textAlign: 'center' }}>{hits > 0 ? `${hits} thing${hits > 1 ? 's' : ''} you may be able to claim` : 'Nothing clearly claimable yet'}</h2>
    <p className="mute" style={{ textAlign: 'center' }}>Read {rows.length} document{rows.length > 1 ? 's' : ''} on this device. Tap one to see details and the message.</p>
    <ul className="tiles">{sorted.map(({ c, a }) => (<li key={c.id}><button className="tile" onClick={() => onOpen(c.id)}><strong>{c.kind ? KIND_EMOJI[c.kind] + ' ' : ' '}{c.name}</strong><span>{c.kind ? kindInfo(c.kind).title : 'Not sure what this is'}{a?.estimate && a.estimate.kind !== 'max_liability' ? ` · about ${money(a.estimate.amount, a.estimate.currency)}` : ''}</span><span className="mute">{a ? HEAD[a.state][1] : 'Tap to choose what it is'}{a?.state === 'needs_more_information' ? ` (${a.missing.length} to answer)` : ''}</span></button></li>))}</ul>
    <button onClick={onAdd}>← Start over</button></section>);
}
