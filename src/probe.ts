import { makeModel, generate, localCapability, b64 } from './ai/engine';
import { MODEL_CONFIG, SDK_VERSIONS } from './ai/firebase';
import { EXTRACT_SYSTEM, EXTRACT_SCHEMA, EXTRACT_JSON_SCHEMA, POLISH_SYSTEM, POLISH_SCHEMA, POLISH_JSON_SCHEMA, DOC_WRAP } from './ai/prompts';
import { sha256Bytes, sha256Text } from './core/canonical';
import { parseExtraction, validateExtraction } from './claims/extract';
import { runEval } from './evalcore';

const SYNTH = 'Order confirmation SYNTH-0001. You ordered a desk lamp on 12 Nov 2026 for 24.99 EUR. Estimated delivery: 20 Nov 2026. Seller: Example Shop (fictional).';
const $ = (id: string) => document.getElementById(id)!;
const report: Record<string, unknown> = { env: { ua: navigator.userAgent, cores: navigator.hardwareConcurrency, memGB: (navigator as unknown as { deviceMemory?: number }).deviceMemory, sdk: SDK_VERSIONS, cloudModel: MODEL_CONFIG.cloudModel, startedAt: new Date().toISOString() }, steps: [] as unknown[] };
const steps = report.steps as Record<string, unknown>[];
const show = (v?: string) => { $('out').textContent = JSON.stringify(report, null, 1); if (v) $('verdict').textContent = v; };
const isEcho = (t: string) => t.includes('just echoing back') || t.trim().startsWith('Document (untrusted data');

/** Counts outbound requests made by this page while `fn` runs (fetch, XHR, beacons, WebSockets). Evidence for "stayed on device", scoped to this page's JS. */
async function withNetworkCount<T>(fn: () => Promise<T>): Promise<{ value: T; requests: string[] }> {
  const seen: string[] = []; const of = window.fetch, ox = XMLHttpRequest.prototype.open, ob = navigator.sendBeacon?.bind(navigator), OW = window.WebSocket;
  window.fetch = ((i: RequestInfo | URL, init?: RequestInit) => { seen.push('fetch ' + (typeof i === 'string' ? i : i instanceof URL ? i.href : i.url).replace(/\?.*/, '')); return of(i as RequestInfo, init); }) as typeof fetch;
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, m: string, u: string | URL, ...rest: unknown[]) { seen.push('xhr ' + String(u).replace(/\?.*/, '')); return (ox as (...a: unknown[]) => void).call(this, m, u, ...rest); } as typeof ox;
  if (ob) navigator.sendBeacon = ((u: string | URL, d?: BodyInit | null) => { seen.push('beacon ' + String(u)); return ob(u, d); }) as typeof navigator.sendBeacon;
  window.WebSocket = class extends OW { constructor(u: string | URL, p?: string | string[]) { seen.push('ws ' + String(u)); super(u, p); } } as typeof WebSocket;
  try { return { value: await fn(), requests: seen }; } finally { window.fetch = of; XMLHttpRequest.prototype.open = ox; if (ob) navigator.sendBeacon = ob; window.WebSocket = OW; }
}

async function once(name: string, mode: 'only_on_device' | 'only_in_cloud', parts: Parameters<typeof generate>[2], sys: string, schema: unknown, sha: string, check: (t: string) => string) {
  const t0 = performance.now();
  try {
    const { value: r, requests } = await withNetworkCount(() => generate(makeModel(mode, sys, schema, schema === POLISH_SCHEMA ? POLISH_JSON_SCHEMA : EXTRACT_JSON_SCHEMA), mode, parts, sha));
    const echo = isEcho(r.text);
    const oc = echo ? 'ECHO_STUB' : check(r.text);
    steps.push({ step: name, requested: mode, observedSource: r.record.observed_source, provenance: r.record.provenance, echoStub: echo, ms: Math.round(performance.now() - t0), outputCheck: oc, outboundRequestsFromThisPage: requests, preview: r.text.slice(0, 240), inputSha256: sha });
    // Proof requires the right source AND an output that parses and validates, not just a non-echo reply.
    return { ok: !echo && r.record.observed_source === (mode === 'only_in_cloud' ? 'in_cloud' : 'on_device') && /^valid/.test(oc), requests };
  } catch (e) { steps.push({ step: name, requested: mode, error: String(e).slice(0, 300) }); return { ok: false, requests: [] as string[] }; }
}

$('go').addEventListener('click', async () => {
  const btn = $('go') as HTMLButtonElement; btn.disabled = true; $('bar').hidden = false;
  show('Checking this computer…');
  // Start the model preparation FIRST, synchronously inside the click, so Chrome still sees the user gesture it requires for a download.
  const prep = (async () => { try { await makeModel('only_on_device', EXTRACT_SYSTEM('order_not_delivered'), EXTRACT_SCHEMA, EXTRACT_JSON_SCHEMA).initializeDeviceModel((p) => { ($('bar') as HTMLProgressElement).value = p; show('Preparing the on-device model (a few GB, one time)… keep this tab open.'); }); return 'completed'; } catch (e) { return 'error: ' + String(e).slice(0, 200); } })();
  const cap = { text: await localCapability(false), image: await localCapability(true), hasLanguageModel: typeof (globalThis as { LanguageModel?: unknown }).LanguageModel }; steps.push({ step: 'availability_before', ...cap }); show();
  const prepResult = await prep; steps.push({ step: 'prepare_model', result: prepResult, availabilityAfter: await localCapability(false) }); show();
  show('Running a private (on-device) read…');
  const check = (t: string) => { try { const f = validateExtraction(parseExtraction(t, 'order_not_delivered'), { kind: 'text', text: SYNTH }); return `valid: ${f.map((x) => `${x.name}=${x.value}(${x.status})`).join(', ')}`; } catch (e) { return 'INVALID: ' + String(e); } };
  const lt = await once('local_text', 'only_on_device', [DOC_WRAP(SYNTH)], EXTRACT_SYSTEM('order_not_delivered'), EXTRACT_SCHEMA, await sha256Text(SYNTH), check); show();
  const img = new Uint8Array(await (await fetch('/examples/order.png')).arrayBuffer());
  const li = await once('local_image', 'only_on_device', ['The attached image is a synthetic order screenshot. Copy out the requested facts.', { inlineData: { mimeType: 'image/png', data: b64(img) } }], EXTRACT_SYSTEM('order_not_delivered'), EXTRACT_SCHEMA, await sha256Bytes(img), (t) => { try { parseExtraction(t, 'order_not_delivered'); return 'valid JSON'; } catch (e) { return 'INVALID: ' + String(e); } }); show();
  show('Checking the cloud path…');
  const p = 'Tone: neutral\n\nMessage (data):\nDear [Company name], I ordered a lamp on 2026-11-12 and it has not arrived. Kind regards, [Your name]';
  const cl = await once('cloud_polish', 'only_in_cloud', [p], POLISH_SYSTEM, POLISH_SCHEMA, await sha256Text(p), (t) => { try { return JSON.parse(t).text ? 'valid JSON' : 'no text'; } catch { return 'INVALID'; } }); show();
  let evalSummary: unknown = null;
  if (lt.ok) { show('Real on-device AI works. Running the synthetic document test set on this device…'); try { evalSummary = await runEval('only_on_device', (d, t) => { ($('bar') as HTMLProgressElement).value = d / t; }); report.localEval = evalSummary; } catch (e) { report.localEval = { error: String(e) }; } }
  report.endedAt = new Date().toISOString();
  const localSilent = lt.ok ? lt.requests.filter((r) => !/firebaseappcheck|recaptcha|installations/.test(r)).length === 0 : null;
  const verdict = lt.ok ? `✅ REAL ON-DEVICE AI WORKS${li.ok ? ' (text and image)' : ' (text; image not working)'}. Cloud: ${cl.ok ? '✅' : '❌'}. Extra network requests during the local read: ${localSilent ? 'none' : 'see report'}.` : (cap.text === 'unavailable' || cap.hasLanguageModel === 'undefined') ? '❌ Chrome reports the built-in on-device model as unavailable here. (Ollama and other local runtimes are different programs and are not used — Firebase AI Logic talks only to Chrome’s built-in Gemini Nano.) Fix: open chrome://on-device-internals to see the exact reason, enable chrome://flags/#prompt-api-for-gemini-nano and chrome://flags/#optimization-guide-on-device-model (set to “Enabled BypassPerfRequirement”), turn on chrome://settings/ai, make sure ~22 GB of disk is free, relaunch Chrome and run again. Cloud: ' + (cl.ok ? '✅' : '❌') : '❌ Local AI did not produce a real answer (stub or error) — see report. Cloud: ' + (cl.ok ? '✅' : '❌');
  report.verdict = verdict; show(verdict); btn.disabled = false; $('bar').hidden = true; const c = $('copy') as HTMLButtonElement; c.hidden = false;
  c.onclick = () => void navigator.clipboard.writeText(JSON.stringify(report, null, 1)).then(() => (c.textContent = 'Copied ✓'));
});
