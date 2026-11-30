/** Opt-in, on-device claim tracker. Stores facts the user confirmed + their draft message + dates. Never the original document, never uploaded. */
export interface Milestone { id: string; label: string; date: string | null; done: boolean; suggested: boolean }
export interface SavedCase {
  id: string; title: string; kind: string; jurisdiction: string; vals: Record<string, string>; draft: string;
  createdAt: string; sentOn: string | null; notes: string; milestones: Milestone[];
}

export interface CaseStore {
  list(): Promise<SavedCase[]>;
  put(c: SavedCase): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
}

export class MemoryCaseStore implements CaseStore {
  private m = new Map<string, SavedCase>();
  async list() { return [...this.m.values()].map((c) => structuredClone(c)); }
  async put(c: SavedCase) { this.m.set(c.id, structuredClone(c)); }
  async remove(id: string) { this.m.delete(id); }
  async clear() { this.m.clear(); }
}

export class IdbCaseStore implements CaseStore {
  constructor(private dbp: Promise<IDBDatabase>) {}
  static open(name = 'claimback-cases', factory: IDBFactory = indexedDB): IdbCaseStore {
    return new IdbCaseStore(new Promise((res, rej) => { const r = factory.open(name, 1); r.onupgradeneeded = () => { r.result.createObjectStore('cases', { keyPath: 'id' }); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  }
  private async run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore, done: (v: T) => void) => void): Promise<T> {
    const db = await this.dbp;
    return new Promise<T>((resolve, reject) => { const t = db.transaction('cases', mode); let out!: T; f(t.objectStore('cases'), (v) => { out = v; }); t.oncomplete = () => resolve(out); t.onerror = () => reject(t.error); t.onabort = () => reject(t.error); });
  }
  list() { return this.run<SavedCase[]>('readonly', (s, done) => { const r = s.getAll(); r.onsuccess = () => done(r.result as SavedCase[]); }); }
  put(c: SavedCase) { return this.run<void>('readwrite', (s) => { s.put(c); }); }
  remove(id: string) { return this.run<void>('readwrite', (s) => { s.delete(id); }); }
  clear() { return this.run<void>('readwrite', (s) => { s.clear(); }); }
}

/** Follow-up suggestions are plain defaults the user can edit; they are not legal deadlines. */
export function followUpMilestones(sentOn: string, days = 14): Milestone[] {
  const d = new Date(sentOn + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + days);
  return [
    { id: 'sent', label: 'Message sent', date: sentOn, done: true, suggested: false },
    { id: 'reply', label: `Reply expected (suggested: ${days} days)`, date: d.toISOString().slice(0, 10), done: false, suggested: true },
    { id: 'escalate', label: 'If no satisfactory reply: take it to the official help route', date: null, done: false, suggested: true },
  ];
}

/** Next undone dated milestone, for the "my claims" list. */
export function nextDue(c: SavedCase, today: string): { label: string; date: string; daysLeft: number } | null {
  const ms = c.milestones.filter((m) => !m.done && m.date).sort((a, b) => a.date!.localeCompare(b.date!));
  const m = ms[0]; if (!m) return null;
  const left = Math.round((Date.parse(m.date! + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86_400_000);
  return { label: m.label, date: m.date!, daysLeft: left };
}

/** Suggested follow-ups after filing a consumer complaint in India (Consumer Protection Act 2019 ss.36-38). Dates are plain defaults, not legal deadlines. */
export function forumMilestones(filedOn: string): Milestone[] {
  const d = new Date(filedOn + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 21);
  return [
    { id: 'filed', label: 'Complaint filed on e-Jagriti', date: filedOn, done: true, suggested: false },
    { id: 'admit', label: 'Check e-Jagriti: the Commission ordinarily decides admission within 21 days', date: d.toISOString().slice(0, 10), done: false, suggested: true },
    { id: 'served', label: 'Note the date the opposite party was served notice (its written version is due in 30 days, extendable by up to 15)', date: null, done: false, suggested: true },
    { id: 'hearing', label: 'Add hearing dates from the cause list; evidence is mainly on affidavit and documents', date: null, done: false, suggested: true },
  ];
}
