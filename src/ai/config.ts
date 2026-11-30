/**
 * Firebase *web app* configuration is public client configuration (not a secret) but must be restricted
 * (API restrictions + App Check enforcement). Nothing private (service accounts, debug tokens, direct Gemini keys)
 * belongs here; values come from build-time env vars.
 */
export interface FirebaseWebConfig { apiKey: string; authDomain: string; projectId: string; appId: string; storageBucket?: string; messagingSenderId?: string }

export function readConfig(env: Record<string, string | undefined> = import.meta.env as unknown as Record<string, string | undefined>): { config: FirebaseWebConfig | null; recaptchaSiteKey: string | null; useDebugAppCheck: boolean; debugToken: string | null } {
  const apiKey = env.VITE_FIREBASE_API_KEY, projectId = env.VITE_FIREBASE_PROJECT_ID, appId = env.VITE_FIREBASE_APP_ID;
  const config = apiKey && projectId && appId ? { apiKey, projectId, appId, authDomain: env.VITE_FIREBASE_AUTH_DOMAIN ?? `${projectId}.firebaseapp.com` } : null;
  return {
    config,
    recaptchaSiteKey: env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY ?? null,
    // Debug provider only ever in dev builds served from localhost; token lives in the browser console / private env, never in repo.
    useDebugAppCheck: env.DEV === 'true' || (env as unknown as { DEV?: boolean }).DEV === true,
    // Only present in .env.development.local (dev mode); production builds never load it.
    debugToken: env.VITE_APPCHECK_DEBUG_TOKEN ?? null,
  };
}
