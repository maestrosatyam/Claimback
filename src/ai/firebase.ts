import { initializeApp, getApps, type FirebaseApp, SDK_VERSION } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider, type AppCheck } from 'firebase/app-check';
import { readConfig } from './config';

export const MODEL_CONFIG = {
  // Pinned on purpose: the SDK's default cloud fallback is gemini-3.5-flash-lite; we state the model explicitly so
  // an alias change during judging cannot silently alter behaviour. Verify against the Firebase console before release.
  cloudModel: 'gemini-3.5-flash-lite',
  promptVersion: 'pf-prompt-1',
} as const;

export const SDK_VERSIONS = { firebase: SDK_VERSION };

let app: FirebaseApp | null = null;
let appCheck: AppCheck | null = null;

export type FirebaseStatus = { ready: true; app: FirebaseApp } | { ready: false; reason: 'not_configured' | 'app_check_not_configured' };

export function getFirebase(): FirebaseStatus {
  if (app) return { ready: true, app };
  const { config, recaptchaSiteKey, useDebugAppCheck, debugToken } = readConfig();
  if (!config) return { ready: false, reason: 'not_configured' };
  if (!recaptchaSiteKey && !useDebugAppCheck) return { ready: false, reason: 'app_check_not_configured' };
  app = getApps()[0] ?? initializeApp(config);
  if (useDebugAppCheck) {
    // Development only (never in production builds). Token is registered privately in the Firebase console.
    (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean | string }).FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken ?? true;
  }
  appCheck = initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(recaptchaSiteKey ?? 'debug-only-placeholder'), isTokenAutoRefreshEnabled: true });
  void appCheck;
  return { ready: true, app };
}
