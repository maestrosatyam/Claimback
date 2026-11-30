import { useEffect, useMemo, useState } from 'react';
import type { Capability } from '../ai/engine';
import { CHECK_URLS, FLAG_STEPS, diagnose, launchCommand, type Diagnosis } from './setupLogic';

function CopyBtn({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [ok, setOk] = useState(false);
  return <button onClick={() => void navigator.clipboard?.writeText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 1800); })}>{ok ? 'Copied ' : label}</button>;
}

/**
 * Guided "private AI reading" setup. A web page cannot flip Chrome flags itself, so this does the next best thing:
 * detect the exact situation, show only the steps that apply, give copy buttons for the chrome:// pages (pages cannot open them),
 * a one-line launch command per OS, a one-click model download when possible, and a live "Check again".
 */
export function PrivateAiSetup(p: { cap: Capability; capImg: Capability; dl: number | null; onPrepare: () => void; onRecheck: () => void; open: boolean; onOpen: (o: boolean) => void }) {
  const open = p.open, setOpen = p.onOpen;
  const [brave, setBrave] = useState(false);
  useEffect(() => { void (navigator as unknown as { brave?: { isBrave?: () => Promise<boolean> } }).brave?.isBrave?.().then(setBrave); }, []);
  const hasApi = typeof (globalThis as { LanguageModel?: unknown }).LanguageModel !== 'undefined';
  const dg: Diagnosis = useMemo(() => diagnose(navigator.userAgent, hasApi, p.cap, brave), [p.cap, hasApi, brave]);
  const cmd = launchCommand(dg.os, location.origin + '/');
  const ready = dg.plan === 'ready';
  const tone = ready ? 'ok' : dg.plan === 'checking' ? '' : 'warn';

  return (
    <section className={'card setup ' + tone} aria-labelledby="setup-h">
      <div className="row">
        <h2 id="setup-h" style={{ margin: 0, fontSize: '1.05rem' }}>{ready ? ' Private AI reading is ready' : ' Private AI reading'}</h2>
        {!ready && dg.plan !== 'checking' && !open && <button className="primary" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide setup' : 'Set it up (about 2 minutes)'}</button>}
        {ready && p.capImg !== 'available' && <span className="mute">Screenshots need one more switch (see below).</span>}
        <button onClick={p.onRecheck}>Check again</button>
      </div>
      <p className="mute" style={{ marginBottom: 0 }}>{dg.headline} {!ready && 'Not needed to use Claimback — without it, everything still works with pattern matching, and you can choose a cloud read you approve.'}</p>

      {dg.plan === 'download' && <div className="row"><button className="primary" onClick={p.onPrepare} disabled={p.dl !== null}>Download the on-device model</button>{p.dl !== null && <progress aria-label="Model download" max={1} value={p.dl} />}</div>}
      {dg.plan === 'downloading' && <progress aria-label="Model download" max={1} value={p.dl ?? undefined} />}

      {open && dg.plan === 'flags' && (<div>
        <h3>Easiest: open Chrome with the right switches</h3>
        {cmd ? (<><p className="mute">{cmd.label}. This starts a separate Chrome profile (your normal one is untouched) with the feature switched on and opens Claimback there.</p><pre tabIndex={0} aria-label="Launch command">{cmd.cmd}</pre><div className="row"><CopyBtn text={cmd.cmd} label="Copy command" /></div></>) : <p className="mute">Use the manual steps below.</p>}
        <h3>Or do it by hand in Chrome</h3>
        <p className="mute">Web pages can’t open chrome:// pages, so copy each address into a new tab.</p>
        <ol>{FLAG_STEPS.map((s) => <li key={s.url}><code>{s.url}</code> → choose <strong>{s.setting}</strong> <span className="mute">— {s.why}</span> <CopyBtn text={s.url} /></li>)}
          <li>Click <strong>Relaunch</strong> at the bottom, reopen Claimback, then press <strong>Check again</strong>.</li></ol>
        <p className="mute">If the choices are greyed out or it still says unavailable, look here (copy and paste into a new tab):</p>
        <ul>{CHECK_URLS.map((c) => <li key={c.url}><code>{c.url}</code> <span className="mute">— {c.why}</span> <CopyBtn text={c.url} /></li>)}</ul>
        <p className="mute">Chrome needs about 22 GB of free disk and, on most computers, 16 GB of memory or a graphics card with 4 GB. The feature is not available on phones, tablets or some managed computers.</p>
      </div>)}
      {open && dg.plan === 'update' && <p>Open <code>chrome://settings/help</code> (copy it into a new tab) to update, then press Check again. <CopyBtn text="chrome://settings/help" /></p>}
      {open && dg.plan === 'switch' && <p>Install Google Chrome from google.com/chrome, open Claimback there, and the on-device option will light up.</p>}
      {open && dg.plan === 'cloud_only' && <p>Nothing to set up on a phone: use <strong>Review and send to Gemini…</strong> after you add a document. You approve exactly what is sent.</p>}
    </section>
  );
}
