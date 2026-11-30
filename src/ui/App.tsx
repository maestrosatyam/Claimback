import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { checkImage, checkText, relevantWindow } from '../core/input';
import { route, type DeviceState } from '../core/routing';
import { buildApprovedDraft, buildApprovedSourceImage, buildApprovedSourceText } from '../core/payload';
import { IdbGrantStore, MemoryGrantStore, type GrantStore } from '../core/grants';
import { LIMITS, type ImageManifest, type InferenceRecord } from '../core/types';
import type { ClaimAssessment, ClaimKind, Jurisdiction } from '../claims/types';
import { draftMessage, fillPlaceholders, unfillPlaceholders, type Tone } from '../claims/draft';
import { detectKinds, looksNonEnglish, suggestJurisdiction } from '../claims/detect';
import { regexExtract } from '../claims/regex';
import { forgetProfile, loadProfile, saveProfile } from '../core/profile';
import { filePieces, UnsupportedFile } from '../claims/files';
import { ExtractionSchemaError, type Extracted } from '../claims/extract';
import { localCapability, NotConfiguredError, SourceViolationError, type Capability } from '../ai/engine';
import { extractLocalImage, extractLocalText, prepareDevice } from '../ai/local';
import { extractApproved, polishApproved, PolishRejected } from '../ai/approved';
import { FIELDS, analyse, applyExtraction, compute, inferDefaults, type Vals } from './forms';
import { ApproveAndSend, ImageRedactor, TextReview } from './CloudSheet';
import { PrivateAiSetup } from './Setup';
import { ByoSettings } from './Byo';
import { BYO_ENABLED, extractByo, loadByo, polishByo, type ByoConfig } from '../ai/byo';
import { AllDetails, Drawer, FactsRow, Hero, MessageCard, MyClaims, QuestionCard, ResultHero, Sweep, TopBar } from './views';
import { KIND_EMOJI, kindInfo, todayIso, type Case, type Img, type Mark } from './util';
import { KINDS } from './forms';
import { diagnose } from './setupLogic';
import { IdbCaseStore, MemoryCaseStore, followUpMilestones, forumMilestones, type CaseStore, type SavedCase } from '../core/cases';


const uid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 10);
const SOURCE_LABEL = { on_device: 'Read privately on this device', in_cloud: 'Read in the cloud (only what you approved)', unknown: 'Read by the model you connected (or where it ran was not reported)' } as const;

function makeCase(name: string, text: string, img: Img | null, locale: string): Case {
  const an = analyse(text, locale);
  const marks: Record<string, Mark> = {}; for (const k of an.prefilled) marks[k] = 'prefilled';
  return { id: uid(), name, text, img, kind: an.kind, jur: an.jur, jurWhy: an.jurWhy, vals: an.vals, marks, records: [], tried: false };
}

export function App() {
  const [cases, setCases] = useState<Case[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [cap, setCap] = useState<Capability>('unknown'); const [capImg, setCapImg] = useState<Capability>('unknown');
  const [online, setOnline] = useState(navigator.onLine);
  const [dl, setDl] = useState<number | null>(null); const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState(''); const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | 'extract' | 'polish'>(null);
  const [tone, setTone] = useState<Tone>('neutral');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [reviewText, setReviewText] = useState(''); const [redacted, setRedacted] = useState<{ bytes: Uint8Array; url: string; manifest: ImageManifest } | null>(null);
  const [drag, setDrag] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [profile, setProfile] = useState(() => loadProfile()); const [remember, setRemember] = useState<boolean>(true);
  const [toast, setToast] = useState<string | null>(null);
  const [byo, setByo] = useState<ByoConfig | null>(() => (BYO_ENABLED ? loadByo(true) ?? loadByo(false) : null));
  const [saved, setSaved] = useState<SavedCase[]>([]);
  const caseStore = useRef<CaseStore | null>(null);
  const getCaseStore = useCallback((): CaseStore => { if (!caseStore.current) { try { caseStore.current = IdbCaseStore.open(); } catch { caseStore.current = new MemoryCaseStore(); } } return caseStore.current; }, []);
  const revs = useRef<Record<string, number>>({}); const store = useRef<GrantStore>(null as unknown as GrantStore); const quota = useRef({ used: 0 }); const abortRef = useRef<AbortController | null>(null);
  if (!store.current) { try { store.current = IdbGrantStore.open(); } catch { store.current = new MemoryGrantStore(); } }

  const cur = cases.find((c) => c.id === active) ?? null;
  const bump = useCallback((id: string) => { revs.current[id] = (revs.current[id] ?? 1) + 1; void store.current.setInputRevision(id, revs.current[id]!); abortRef.current?.abort(); }, []);
  const upd = useCallback((id: string, f: (c: Case) => Case) => setCases((cs) => cs.map((c) => (c.id === id ? f(c) : c))), []);

  // Only look for saved claims if the user has saved one before (no database is created otherwise).
  useEffect(() => { void (async () => { try { const dbs = await (indexedDB as IDBFactory & { databases?: () => Promise<{ name?: string }[]> }).databases?.(); if (dbs?.some((d) => d.name === 'claimback-cases')) setSaved(await getCaseStore().list()); } catch { /* ignore */ } })(); }, [getCaseStore]);
  useEffect(() => { const on = () => setOnline(true), off = () => setOnline(false); addEventListener('online', on); addEventListener('offline', off); void localCapability(false).then(setCap); void localCapability(true).then(setCapImg); return () => { removeEventListener('online', on); removeEventListener('offline', off); }; }, []);

  const addCases = useCallback((incoming: Case[]) => {
    if (!incoming.length) return; for (const c of incoming) { revs.current[c.id] = 1; void store.current.setInputRevision(c.id, 1); }
    setCases((cs) => [...cs, ...incoming]); setActive(incoming.length === 1 ? incoming[0]!.id : null); setError(null); setSheet(null);
  }, []);
  const intakeText = useCallback((name: string, text: string) => { const c = checkText(text); if (!c.ok) { setError(c.reason); return; } addCases([makeCase(name, text, null, navigator.language)]); }, [addCases]);
  const intakeFiles = useCallback(async (files: File[]) => {
    const out: Case[] = []; setError(null);
    for (const f of files.slice(0, 200)) {
      if (/\.(png|jpe?g)$/i.test(f.name) || /^image\/(png|jpeg)$/.test(f.type)) {
        const bytes = new Uint8Array(await f.arrayBuffer()); const c = checkImage(bytes); if (!c.ok) { setStatus(''); setError(`${f.name}: ${c.reason}`); continue; }
        const blob = new Blob([bytes as BlobPart], { type: c.header!.mime }); out.push(makeCase(f.name, '', { bytes, blob, url: URL.createObjectURL(blob), mime: c.header!.mime }, navigator.language));
      } else try { for (const p of await filePieces(f)) { if (checkText(p.text).ok) out.push(makeCase(p.name, p.text, null, navigator.language)); } } catch (e) { if (e instanceof UnsupportedFile) { setStatus(''); setError(e.message); } else throw e; }
    }
    if (!out.length) setError((cur) => cur ?? 'Nothing readable in those files. Try pasting the text, or a PNG/JPEG screenshot.');
    addCases(out);
  }, [addCases]);

  // paste anywhere: image or text
  useEffect(() => {
    const h = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'TEXTAREA' || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      const f = [...(e.clipboardData?.files ?? [])]; if (f.length) { e.preventDefault(); void intakeFiles(f); return; }
      const t = e.clipboardData?.getData('text'); if (t?.trim()) { e.preventDefault(); intakeText('Pasted text', t); }
    };
    addEventListener('paste', h); return () => removeEventListener('paste', h);
  }, [intakeFiles, intakeText]);

  // automatic private read once, when a ready on-device model exists (no click needed; never uploads)
  useEffect(() => {
    if (!cur || cur.tried || !cur.kind) return;
    const device: DeviceState = cur.img ? capImg : cap;
    if (device !== 'available' || (!cur.text && !cur.img) || Array.from(cur.text).length > LIMITS.maxTextCodePoints) return;
    upd(cur.id, (c) => ({ ...c, tried: true })); void readPrivately(cur);
  }, [cur?.id, cur?.kind, cap, capImg]); // eslint-disable-line

  const device: DeviceState = cur?.img ? capImg : cap;
  const assessment = useMemo(() => (cur?.kind && cur.jur ? compute(cur.kind, cur.jur, { ...cur.vals, jurisdiction: cur.jur }, todayIso()) : null), [cur]);
  const fillVals = useMemo(() => ({ name: profile.name, contact: profile.contact, ref: cur?.vals.reference ?? '', company: cur?.vals.merchant ?? '' }), [profile, cur?.vals.reference, cur?.vals.merchant]);
  const autoDraft = useMemo(() => (assessment && cur ? fillPlaceholders(draftMessage(assessment, { merchantOrAirline: cur.vals.merchant ?? '', amountText: cur.vals.amount ? `${cur.vals.amount} ${cur.vals.currency ?? ''}`.trim() : null, name: profile.name, contact: profile.contact, ref: cur.vals.reference, extra: { flightDate: cur.vals.flightDate ?? '', delay: cur.vals.delay ? `${cur.vals.delay} minutes` : '', statementDate: cur.vals.statementDate ?? '', journeyDate: cur.vals.journeyDate ?? '', chargeDate: cur.vals.chargeDate ?? '', problem: cur.vals.problem ?? '', place: cur.vals.place ?? '', causeDate: cur.vals.causeDate ?? '', what: cur.vals.what ?? '', want: cur.vals.want ?? '', incidentDate: cur.vals.incidentDate ?? '', item: cur.vals.item ?? '', fault: cur.vals.fault ?? '', reportNo: cur.vals.reportNo ?? '', arrivalDate: cur.vals.arrivalDate ?? '', eventDate: cur.vals.eventDate ?? '', cancelledBefore: cur.vals.cancelledBefore ?? '', cancelledOn: cur.vals.cancelledOn ?? '', reason: cur.vals.reason ?? '' } }, tone), fillVals) : ''), [assessment, cur, tone, profile, fillVals]);
  const draft = cur ? drafts[cur.id] ?? autoDraft : '';

  async function recheck() { setCap(await localCapability(false)); setCapImg(await localCapability(true)); setStatus('Checked this device again.'); }
  async function prepare() {
    setError(null); setDl(0); setStatus('Preparing private reading (one-time download).');
    try { await prepareDevice(cur?.kind ?? 'general_complaint', setDl); } catch (e) { setError(friendly(e)); }
    setDl(null); setCap(await localCapability(false)); setCapImg(await localCapability(true));
  }
  async function readPrivately(c: Case) {
    if (!c.kind) return; setBusy('Reading privately on this device…'); const ac = new AbortController(); abortRef.current = ac; const rev = revs.current[c.id];
    try {
      const out = c.img ? await extractLocalImage(c.kind, c.img.bytes, c.img.mime, ac.signal) : await extractLocalText(c.kind, c.text, ac.signal);
      if (rev === revs.current[c.id]) applyFields(c.id, c.kind, out.fields, out.records);
    } catch (e) { if (!(e instanceof DOMException)) setError(friendly(e)); }
    setBusy(null);
  }
  function applyFields(id: string, kind: ClaimKind, fields: Extracted[], recs: InferenceRecord[]) {
    upd(id, (c) => {
      const marks = { ...c.marks }; const take = fields.filter((f) => f.status !== 'invalid');
      // keep an existing value the user/regex already has unless it is empty; flag disagreements instead of silently overwriting
      const next: Vals = { ...c.vals };
      for (const f of take) { const d = FIELDS[kind].find((x) => x.extract === f.name); if (!d) continue; if (!next[d.key]) { next[d.key] = f.value; marks[d.key] = f.status; } else if (next[d.key] !== f.value) marks[d.key] = 'not_found_in_text'; else marks[d.key] = f.status; }
      const inf = inferDefaults(kind, c.jur, next, c.text); for (const k of inf.filled) marks[k] = 'prefilled'; return { ...c, vals: inf.vals, marks, records: recs };
    });
    setStatus('Read your document. Check the highlighted answers.');
  }

  async function saveCase(c: Case, a: ClaimAssessment, draftText: string, sentOn: string | null = null) {
    const prev = saved.find((x) => x.id === c.id);
    const rec: SavedCase = { id: c.id, title: `${kindInfo(c.kind!).title}${c.vals.merchant ? ' — ' + c.vals.merchant : ''}`, kind: c.kind!, jurisdiction: c.jur!, vals: c.vals, draft: draftText, createdAt: prev?.createdAt ?? new Date().toISOString(), sentOn: sentOn ?? prev?.sentOn ?? null, notes: prev?.notes ?? '',
      milestones: [...(sentOn || prev?.sentOn ? (c.kind === 'consumer_forum' ? forumMilestones : followUpMilestones)((sentOn ?? prev!.sentOn)!) : []), ...a.deadlines.filter((d) => d.date && /^\d{4}-\d{2}-\d{2}$/.test(d.date)).map((d, i) => ({ id: 'dl' + i, label: d.label, date: d.date, done: false, suggested: false }))] };
    await getCaseStore().put(rec); setSaved(await getCaseStore().list()); setStatus('Saved on this device. You can delete it any time under My claims.');
  }
  async function patchSaved(id: string, f: (c: SavedCase) => SavedCase) { const c = saved.find((x) => x.id === id); if (!c) return; await getCaseStore().put(f(c)); setSaved(await getCaseStore().list()); }
  function openSaved(c: SavedCase) { const cs: Case = { id: c.id, name: c.title, text: '', img: null, kind: c.kind as ClaimKind, jur: c.jurisdiction as Jurisdiction, jurWhy: '', vals: c.vals, marks: {}, records: [], tried: true }; revs.current[c.id] = 1; void store.current.setInputRevision(c.id, 1); setCases([cs]); setDrafts({ [c.id]: c.draft }); setActive(c.id); }

  function setKind(id: string, kind: ClaimKind) {
    upd(id, (c) => { const an = analyse(c.text, navigator.language, kind); const allowed = kindInfo(kind).jurisdictions.map((j) => j[0]); const jur = (c.jur && allowed.includes(c.jur) ? c.jur : (allowed[0] as Jurisdiction)); const marks: Record<string, Mark> = {}; for (const k of an.prefilled) marks[k] = 'prefilled'; return { ...c, kind, jur, vals: an.vals, marks, tried: false }; });
  }
  const setVal = (id: string, k: string, v: string) => { upd(id, (c) => { const { [k]: _m, ...rest } = c.marks; return { ...c, vals: { ...c.vals, [k]: v }, marks: rest }; }); };


  const aiPlan = diagnose(navigator.userAgent, typeof (globalThis as { LanguageModel?: unknown }).LanguageModel !== 'undefined', cap).plan;
  const rows = cases.map((c) => ({ c, a: c.kind && c.jur ? compute(c.kind, c.jur, { ...c.vals, jurisdiction: c.jur }, todayIso()) : null }));
  const needsQ = !!assessment && assessment.state === 'needs_more_information';
  const onProfile = (n: string, ct: string) => { const p = { name: n, contact: ct }; setProfile(p); if (remember) saveProfile(p); };
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(null), 2200); };
  const back = () => { setActive(null); if (cases.length === 1) setCases([]); window.scrollTo({ top: 0 }); };

  return (
    <main onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); void intakeFiles([...e.dataTransfer.files]); }}>
      <TopBar aiPlan={aiPlan} showHome={!!cur} onHome={() => { setCases([]); setActive(null); setSheet(null); window.scrollTo({ top: 0 }); }} onSetup={() => setSetupOpen(!setupOpen)} />
      <div role="status" aria-live="polite" className="sr">{status}{busy ?? ''}</div>
      {setupOpen && <Drawer title="Private AI" onClose={() => setSetupOpen(false)}>
            <PrivateAiSetup cap={cap} capImg={capImg} dl={dl} onPrepare={() => void prepare()} onRecheck={() => void recheck()} open={true} onOpen={(o) => { if (!o) setSetupOpen(false); }} />
        {BYO_ENABLED && <ByoSettings value={byo} onChange={setByo} />}
      </Drawer>}

      {!cur && cases.length === 0 && (<>
        <Hero drag={drag} onText={intakeText} onFiles={intakeFiles} error={error} />
        {saved.length > 0 && <MyClaims saved={saved} onOpen={openSaved} onSentToday={(c) => void patchSaved(c.id, (x) => ({ ...x, sentOn: todayIso(), milestones: [...followUpMilestones(todayIso()), ...x.milestones.filter((m) => m.id.startsWith('dl'))] }))} onToggle={(c, mid) => void patchSaved(c.id, (x) => ({ ...x, milestones: x.milestones.map((m) => (m.id === mid ? { ...m, done: !m.done } : m)) }))} onDelete={(c) => void getCaseStore().remove(c.id).then(async () => setSaved(await getCaseStore().list()))} onClear={() => void getCaseStore().clear().then(() => setSaved([]))} />}
      </>)}
      {!cur && cases.length > 0 && <Sweep rows={rows} onOpen={setActive} onAdd={() => setCases([])} />}

      {cur && (<>
        <div className="crumb"><button className="ghost" onClick={back} style={{ minHeight: 36, padding: '4px 10px' }}>← {cases.length > 1 ? 'All results' : 'Start over'}</button>
          {cur.kind && <span className="topic">{kindInfo(cur.kind).title}</span>}</div>

        {!cur.kind && (<section className="card q"><div className="qn">One quick thing</div><h2>What is this about?</h2><div className="answers">{KINDS.map((k) => <button key={k.kind} onClick={() => setKind(cur.id, k.kind)}>{KIND_EMOJI[k.kind]} {k.title}</button>)}</div></section>)}

        {error && <p role="alert" className="boundary" style={{ background: 'var(--bad-soft)' }}>{error}</p>}

        {sheet === 'extract' && cur.kind && <section className="card" aria-labelledby="fb"><h2 id="fb">Cloud read — you decide what is sent</h2>
          {cur.img ? <ImageRedactor source={cur.img} onReady={setRedacted} /> : <TextReview original={cur.text} value={reviewText} onChange={setReviewText} />}
          <ApproveAndSend store={store.current} quota={quota.current} online={online} onClose={() => setSheet(null)} blockedText={(b) => `Blocked before sending (${b}). Approve again if you still want this.`}
            payload={cur.img ? (redacted ? buildApprovedSourceImage({ inputId: cur.id, inputRevision: revs.current[cur.id] ?? 1, payloadId: 'payload_img_' + (revs.current[cur.id] ?? 1), claimKind: cur.kind, manifest: redacted.manifest }) : null) : reviewText.trim() && Array.from(reviewText).length <= LIMITS.maxTextCodePoints ? buildApprovedSourceText({ inputId: cur.id, inputRevision: revs.current[cur.id] ?? 1, payloadId: 'payload_txt_' + (revs.current[cur.id] ?? 1), claimKind: cur.kind, reviewedText: reviewText }) : null}
            blob={redacted?.bytes ?? null} blobUrl={redacted?.url} purpose="hybrid_check" mode="prefer_on_device" label={byo ? 'Send to my model' : 'Send this to Gemini'}
            send={({ payload, blob, signal }) => (byo ? extractByo(byo, payload, signal) : extractApproved(payload, blob, signal))} onResult={(r) => { applyFields(cur.id, cur.kind!, r.fields, r.records); setSheet(null); }} onError={(e) => setError(friendly(e))} />
        </section>}

        {cur.kind && cur.jur && assessment && (<>
          {needsQ ? (<><FactsRow c={cur} onEdit={() => undefined} /><QuestionCard c={cur} onSet={(k, v) => setVal(cur.id, k, v)} />{assessment.missing.length > 0 && !assessment.missing[0]!.includes('""') && <p className="mute">{assessment.missing[0]}</p>}</>) : (<>
            <ResultHero a={assessment} caseId={cur.id} readBy={cur.records.length ? SOURCE_LABEL[cur.records[cur.records.length - 1]!.observed_source] : 'Read on this device with pattern matching. No AI was used.'} onWrite={() => document.getElementById('msg')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} />
            <FactsRow c={cur} onEdit={() => undefined} />
            <MessageCard a={assessment} jur={cur.jur} c={cur} draft={draft} tone={tone} profile={profile} remember={remember} onProfile={onProfile} onRemember={(b) => { setRemember(b); if (b) saveProfile(profile); else forgetProfile(); }} onForget={() => { forgetProfile(); setProfile({ name: '', contact: '' }); }} onVal={(k, v) => { setVal(cur.id, k, v); setDrafts(({ [cur.id]: _x, ...r }) => r); }} onTone={(t) => { setTone(t); setDrafts(({ [cur.id]: _x, ...r }) => r); }} onDraft={(t) => { setDrafts({ ...drafts, [cur.id]: t }); bump(cur.id); }} onRegen={() => setDrafts(({ [cur.id]: _x, ...r }) => r)} edited={cur.id in drafts} onPolish={() => setSheet('polish')} onCopied={() => flash('Copied — paste it into your email')} savedAlready={saved.some((x) => x.id === cur.id)} onSave={(sent) => void saveCase(cur, assessment, draft, sent ? todayIso() : null)} />
          </>)}
          <AllDetails c={cur} onSet={(k, v) => setVal(cur.id, k, v)} />
        </>)}
        {cur.kind && (cur.text || cur.img) && (<>
          {cur.text && looksNonEnglish(cur.text) && <p className="boundary">This doesn’t look like English. The built-in reader only understands English — let Gemini read it below.</p>}
          {device === 'downloadable' && <div className="setupbar"><span> One tap to read documents privately on your device (one-time download).</span><button className="primary" onClick={() => void prepare()} disabled={dl !== null}>Turn on</button>{dl !== null && <progress aria-label="Model download" max={1} value={dl} />}</div>}
          {device !== 'available' && device !== 'downloadable' && cur.records.length === 0 && !sheet && (<details className="aiopt"><summary>Add AI reading (optional)</summary><div className="setupbar"><span>You review and mask the text first, then approve exactly what is sent.</span><button className="primary" onClick={() => { setReviewText(cur.text.length > LIMITS.maxTextCodePoints ? relevantWindow(cur.text, LIMITS.maxTextCodePoints) : cur.text); setSheet('extract'); }}>Review &amp; send to Gemini…</button><button className="ghost" onClick={() => { setSetupOpen(true); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Use private on-device AI instead</button></div></details>)}
          {busy && <p role="status" className="mute"> {busy} <button onClick={() => abortRef.current?.abort()}>Cancel</button></p>}
        </>)}
        {cur.kind && (<details className="card flat"><summary>Wrong topic or region?</summary>
          <div className="row" style={{ paddingBottom: 10 }}>
            <select aria-label="What is this about?" value={cur.kind} onChange={(e) => setKind(cur.id, e.target.value as ClaimKind)}>{KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.title}</option>)}</select>
            <select aria-label="Which rules apply?" value={cur.jur ?? ''} onChange={(e) => upd(cur.id, (c) => { const jur = e.target.value as Jurisdiction; const { vals, filled } = inferDefaults(c.kind!, jur, { ...c.vals, departs: c.marks.departs === 'prefilled' ? '' : c.vals.departs ?? '' }, c.text); const marks = { ...c.marks }; for (const k of filled) marks[k] = 'prefilled'; return { ...c, jur, jurWhy: '', vals, marks }; })}>{!cur.jur && <option value="">Where are you covered?</option>}{kindInfo(cur.kind).jurisdictions.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </div>
          {cur.img ? <img alt="Document you chose" src={cur.img.url} style={{ maxWidth: '100%', maxHeight: 220, borderRadius: 12 }} /> : <details><summary>What we read</summary><div className="source">{cur.text.slice(0, 1500)}</div></details>}
        </details>)}


        {sheet === 'polish' && assessment && cur && <section className="card" aria-labelledby="pl"><h2 id="pl">Rephrase with Gemini</h2>
          <p>Only the message below — with its [placeholders] instead of your name, contact and reference — would be sent. The reply is checked: it must keep every date, number and legal term and add no links or threats, or it is thrown away. Your details are filled back in here, on your device.</p>
          <ApproveAndSend store={store.current} quota={quota.current} online={online} onClose={() => setSheet(null)} blockedText={(b) => `Blocked before sending (${b}). Approve again if you still want this.`}
            payload={buildApprovedDraft({ inputId: cur.id, inputRevision: revs.current[cur.id] ?? 1, payloadId: 'payload_draft_' + (revs.current[cur.id] ?? 1), claimKind: assessment.kind, draftText: unfillPlaceholders(draft, fillVals), tone })}
            blob={null} purpose="deeper_explanation" mode="only_in_cloud" label={byo ? 'Rephrase with my model' : 'Rephrase with Gemini'} send={({ payload, signal }) => (byo ? polishByo(byo, payload, signal) : polishApproved(payload, signal))}
            onResult={(r) => { setDrafts({ ...drafts, [cur.id]: fillPlaceholders(r.text, fillVals) }); upd(cur.id, (c) => ({ ...c, records: r.records })); setSheet(null); flash('Rephrased — please read it once more'); }}
            onError={(e) => setError(e instanceof PolishRejected ? `The cloud wording was discarded because it ${e.message}. Your message is unchanged.` : friendly(e))} />
        </section>}
      </>)}

      <footer className="foot"><p>Estimates from published consumer-rights rules (sources beside each reason) — not legal advice. Nothing leaves your device unless you approve exactly what is sent. No account, no tracking.</p><p>Covers flights, trains, luggage, orders, faulty goods, returns, package holidays, subscriptions and card/UPI problems in the EU, UK, US and India — and says so plainly when it can’t help.</p></footer>
      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  );
}

function friendly(e: unknown): string {
  if (e instanceof NotConfiguredError) return 'This build is not connected to Firebase, so no AI step can run. You can still answer the questions by hand.';
  if (e instanceof SourceViolationError) return 'Blocked: that step would not have stayed on this device.';
  if (e instanceof ExtractionSchemaError) return 'The model’s answer could not be used (' + e.message + '). Nothing was filled in — please answer the questions by hand.';
  if (e instanceof DOMException && e.name === 'AbortError') return 'Cancelled.';
  const msg = e instanceof Error ? e.message : '';
  if (/429|spending cap|quota|RESOURCE_EXHAUSTED/i.test(msg)) return 'Cloud AI is temporarily unavailable (its usage limit has been reached). Nothing was sent. Claimback still works without it — the answer above comes from pattern matching on your device — or try again later.';
  if (/App Check|403|appCheck/i.test(msg)) return 'Cloud AI could not verify this browser (App Check). Nothing was sent. The rest of Claimback still works.';
  return 'That step did not finish: ' + msg + '.';
}
