import type { Capability } from '../ai/engine';

export type Browser = 'chrome' | 'edge' | 'brave' | 'opera' | 'firefox' | 'safari' | 'other';
export type Os = 'linux' | 'mac' | 'windows' | 'android' | 'ios' | 'other';
export interface Diagnosis {
  browser: Browser; os: Os; chromeMajor: number | null; mobile: boolean; cap: Capability; hasApi: boolean;
  /** What the user should do next, in one line. */
  headline: string;
  /** ready = nothing to do; download = one button; flags = copy-paste steps; update/switch/cloud_only = different advice. */
  plan: 'ready' | 'downloading' | 'download' | 'flags' | 'update' | 'switch' | 'cloud_only' | 'checking';
}

export const MIN_CHROME = 139;
export function parseUa(ua: string, brave = false): { browser: Browser; os: Os; chromeMajor: number | null; mobile: boolean } {
  const os: Os = /Android/i.test(ua) ? 'android' : /iPhone|iPad|iPod/i.test(ua) ? 'ios' : /Windows/i.test(ua) ? 'windows' : /Mac OS X|Macintosh/i.test(ua) ? 'mac' : /Linux|X11|CrOS/i.test(ua) ? 'linux' : 'other';
  const mobile = os === 'android' || os === 'ios' || /Mobile/i.test(ua);
  const chromeMajor = Number(/(?:Chrome|CriOS)\/(\d+)/.exec(ua)?.[1] ?? NaN) || null;
  const browser: Browser = /Firefox\//.test(ua) ? 'firefox' : /Edg\//.test(ua) ? 'edge' : /OPR\//.test(ua) ? 'opera' : brave ? 'brave' : /Chrome\/|CriOS\//.test(ua) ? 'chrome' : /Safari\//.test(ua) ? 'safari' : 'other';
  return { browser, os, chromeMajor, mobile };
}

export function diagnose(ua: string, hasApi: boolean, cap: Capability, brave = false): Diagnosis {
  const p = parseUa(ua, brave);
  const d = (plan: Diagnosis['plan'], headline: string): Diagnosis => ({ ...p, cap, hasApi, plan, headline });
  if (cap === 'available') return d('ready', 'Private AI reading is ready on this device.');
  if (cap === 'downloading') return d('downloading', 'The on-device model is downloading…');
  if (cap === 'downloadable') return d('download', 'One click to download the on-device model (one time, a few GB).');
  if (p.mobile) return d('cloud_only', 'On-device AI reading needs desktop Chrome. On a phone you can still use the cloud option — you approve exactly what is sent.');
  if (p.browser === 'firefox' || p.browser === 'safari' || p.browser === 'other') return d('switch', 'On-device AI reading works in desktop Google Chrome (version 139 or newer). This browser can’t do it.');
  if (p.chromeMajor !== null && p.chromeMajor < MIN_CHROME) return d('update', `Update Chrome — you have version ${p.chromeMajor}; on-device AI needs ${MIN_CHROME} or newer.`);
  if (cap === 'unknown') return d('checking', 'Checking this device…');
  if (p.browser === 'edge' || p.browser === 'opera' || p.browser === 'brave') return d('flags', `${p.browser === 'edge' ? 'Edge' : p.browser === 'brave' ? 'Brave' : 'Opera'} has its own on-device AI rules and often blocks this. Google Chrome is the supported browser.`);
  return d('flags', hasApi ? 'Chrome has the feature but it is switched off or not allowed on this computer. These steps usually fix it.' : 'This Chrome has not exposed the on-device AI feature yet. These steps usually fix it.');
}

export const SWITCHES = 'PromptAPIForGeminiNano,PromptAPIForGeminiNanoMultimodalInput,OptimizationGuideOnDeviceModel:BypassPerfRequirement/true';
/** One command per OS that starts Chrome with a separate clean profile and the switches on, then opens this app. */
export function launchCommand(os: Os, url: string): { label: string; cmd: string } | null {
  const prof = '.claimback-chrome';
  if (os === 'linux') return { label: 'Linux — paste into a terminal', cmd: `google-chrome --user-data-dir="$HOME/${prof}" --no-first-run --enable-features="${SWITCHES}" ${url}` };
  if (os === 'mac') return { label: 'macOS — paste into Terminal', cmd: `open -na "Google Chrome" --args --user-data-dir="$HOME/${prof}" --no-first-run --enable-features="${SWITCHES}" ${url}` };
  if (os === 'windows') return { label: 'Windows — paste into Win+R (Run)', cmd: `"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --user-data-dir="%USERPROFILE%\\${prof}" --no-first-run --enable-features="${SWITCHES}" ${url}` };
  return null;
}

export const FLAG_STEPS: { url: string; setting: string; why: string }[] = [
  { url: 'chrome://flags/#prompt-api-for-gemini-nano', setting: 'Enabled', why: 'turns on Chrome’s built-in AI feature' },
  { url: 'chrome://flags/#optimization-guide-on-device-model', setting: 'Enabled BypassPerfRequirement', why: 'lets the model install even if Chrome rates the computer as slow' },
  { url: 'chrome://flags/#prompt-api-for-gemini-nano-multimodal-input', setting: 'Enabled', why: 'needed to read screenshots (optional)' },
];
export const CHECK_URLS = [
  { url: 'chrome://on-device-internals', why: 'shows exactly why the model is not ready (disk space, policy, hardware)' },
  { url: 'chrome://settings/ai', why: 'make sure “On-device AI” is switched on' },
  { url: 'chrome://policy', why: 'if your organisation manages Chrome, a policy may block the feature' },
];
