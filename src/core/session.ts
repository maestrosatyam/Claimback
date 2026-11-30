/** Binds results to the input revision + policy they were produced for; late results never replace a newer review. */
export interface Tagged<T> { inputId: string; revision: number; policyVersion: string; value: T; at: string }

export class ResultSlot<T> {
  current: Tagged<T> | null = null;
  historical: Tagged<T>[] = [];
  private rev = new Map<string, number>();
  setRevision(inputId: string, revision: number, policyVersion: string) {
    this.rev.set(inputId, revision);
    this.policy = policyVersion;
    if (this.current && (this.current.inputId !== inputId || this.current.revision !== revision || this.current.policyVersion !== policyVersion)) {
      this.historical.push(this.current); this.current = null;
    }
  }
  private policy = '';
  /** Returns true if the result became current; otherwise it is kept as historical and shown as out of date. */
  offer(t: Tagged<T>): boolean {
    if (this.rev.get(t.inputId) === t.revision && this.policy === t.policyVersion) { if (this.current) this.historical.push(this.current); this.current = t; return true; }
    this.historical.push(t);
    return false;
  }
}
