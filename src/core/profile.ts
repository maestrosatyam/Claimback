/** Optional "sign as" details, saved only on this device (localStorage) and only filled into messages locally — never sent to any AI. */
export interface Profile { name: string; contact: string }
const KEY = 'claimback-profile';
export function loadProfile(storage: Pick<Storage, 'getItem'> = localStorage): Profile {
  try { const v = JSON.parse(storage.getItem(KEY) ?? '{}') as Partial<Profile>; return { name: String(v.name ?? ''), contact: String(v.contact ?? '') }; } catch { return { name: '', contact: '' }; }
}
export function saveProfile(p: Profile, storage: Pick<Storage, 'setItem' | 'removeItem'> = localStorage): void {
  try { if (!p.name && !p.contact) storage.removeItem(KEY); else storage.setItem(KEY, JSON.stringify(p)); } catch { /* storage blocked: details just are not remembered */ }
}
export function forgetProfile(storage: Pick<Storage, 'removeItem'> = localStorage): void { try { storage.removeItem(KEY); } catch { /* ignore */ } }
