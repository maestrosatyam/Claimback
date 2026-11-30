import { runEval } from './evalcore';
const out = document.getElementById('out')!, prog = document.getElementById('prog')!;
const go = (m: 'only_in_cloud' | 'only_on_device') => void runEval(m, (d, t) => (prog.textContent = `${d}/${t}`)).then((r) => { out.textContent = JSON.stringify(r, null, 1); (window as unknown as { __res: unknown }).__res = r; }).catch((e) => (out.textContent = String(e)));
document.getElementById('run-cloud')!.addEventListener('click', () => go('only_in_cloud'));
document.getElementById('run-local')!.addEventListener('click', () => go('only_on_device'));
