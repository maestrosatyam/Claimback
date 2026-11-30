import { useState } from 'react';
import { BYO_PRESETS, clearByo, saveByo, type ByoConfig } from '../ai/byo';

/** Advanced, opt-in: send approved content to your own model instead of Firebase AI Logic. Only rendered in builds with VITE_ENABLE_BYO=true. */
export function ByoSettings(p: { value: ByoConfig | null; onChange: (c: ByoConfig | null) => void }) {
  const [cfg, setCfg] = useState<ByoConfig>(p.value ?? { ...BYO_PRESETS[0]!.cfg, key: '' });
  const [remember, setRemember] = useState(false);
  const host = (() => { try { return new URL(cfg.endpoint).host; } catch { return cfg.endpoint; } })();
  return (<section className="card" aria-labelledby="byo-h">
    <h2 id="byo-h" style={{ fontSize: '1.05rem' }}> Use your own model <span className="chip warn">advanced</span></h2>
    <p className="mute">Instead of the built-in cloud AI, Claimback can send the text you approve to a model you choose: your own Gemini API key, Ollama or LM Studio on this computer, or any OpenAI-compatible service. It does <strong>not</strong> go through Firebase AI Logic, and your key stays in this browser. Text only (no images).</p>
    <div className="field"><label htmlFor="byop">What do you use?</label><select id="byop" value="" onChange={(e) => { const pr = BYO_PRESETS[Number(e.target.value)]; if (pr) setCfg({ ...pr.cfg, key: cfg.key }); }}><option value="">Choose a preset…</option>{BYO_PRESETS.map((x, i) => <option key={x.label} value={i}>{x.label}</option>)}</select></div>
    <div className="signas"><div className="field" style={{ margin: 0 }}><label htmlFor="bye">Endpoint</label><input id="bye" value={cfg.endpoint} onChange={(e) => setCfg({ ...cfg, endpoint: e.target.value })} placeholder="https://… or http://localhost:11434/v1" /></div>
      <div className="field" style={{ margin: 0 }}><label htmlFor="bym">Model name</label><input id="bym" value={cfg.model} onChange={(e) => setCfg({ ...cfg, model: e.target.value })} /></div></div>
    <div className="field"><label htmlFor="byk">API key (not needed for local servers)</label><input id="byk" type="password" autoComplete="off" value={cfg.key} onChange={(e) => setCfg({ ...cfg, key: e.target.value })} /></div>
    <label className="opt"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />Remember on this device (otherwise it is forgotten when you close the tab)</label>
    <p className="mute">Local servers must allow this page’s origin (for Ollama: set <code>OLLAMA_ORIGINS</code>). Whatever you approve in the review sheet goes to <strong>{host || 'your endpoint'}</strong> and nowhere else.</p>
    <div className="row"><button className="primary" disabled={!cfg.endpoint || !cfg.model} onClick={() => { saveByo(cfg, remember); p.onChange(cfg); }}>{p.value ? 'Update' : 'Use my model'}</button>{p.value && <button onClick={() => { clearByo(); p.onChange(null); }}>Go back to the built-in AI</button>}</div>
  </section>);
}
