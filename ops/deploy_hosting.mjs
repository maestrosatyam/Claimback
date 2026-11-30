// Deploys ./dist to Firebase Hosting through the REST API with the caller's gcloud access token (no firebase-tools login needed).
// Usage: TOKEN=$(gcloud auth print-access-token) node ops/deploy_hosting.mjs <project> <site>
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

const [project, site] = process.argv.slice(2);
const token = process.env.TOKEN;
if (!project || !site || !token) { console.error('usage: TOKEN=... node ops/deploy_hosting.mjs <project> <site>'); process.exit(2); }
const H = { Authorization: `Bearer ${token}`, 'x-goog-user-project': project, 'Content-Type': 'application/json' };
const api = async (url, init = {}) => { const r = await fetch(url, { ...init, headers: { ...H, ...(init.headers ?? {}) } }); const t = await r.text(); if (!r.ok) throw new Error(`${r.status} ${url}\n${t}`); return t ? JSON.parse(t) : {}; };
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const cfg = JSON.parse(readFileSync('firebase.json', 'utf8')).hosting;
const files = new Map();
for (const f of walk('dist')) { const gz = gzipSync(readFileSync(f), { level: 9 }); files.set('/' + posix.relative('dist', f.split('\\').join('/')), { gz, hash: createHash('sha256').update(gz).digest('hex') }); }
const base = 'https://firebasehosting.googleapis.com/v1beta1';
const ver = await api(`${base}/sites/${site}/versions`, { method: 'POST', body: JSON.stringify({ config: { headers: (cfg.headers ?? []).map((h) => ({ glob: h.source, headers: Object.fromEntries(h.headers.map((x) => [x.key, x.value])) })) } }) });
const pop = await api(`${base}/${ver.name}:populateFiles`, { method: 'POST', body: JSON.stringify({ files: Object.fromEntries([...files].map(([p, v]) => [p, v.hash])) }) });
const need = new Set(pop.uploadRequiredHashes ?? []);
for (const [p, v] of files) if (need.has(v.hash)) { const r = await fetch(`${pop.uploadUrl}/${v.hash}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' }, body: v.gz }); if (!r.ok) throw new Error(`upload ${p}: ${r.status} ${await r.text()}`); }
await api(`${base}/${ver.name}?update_mask=status`, { method: 'PATCH', body: JSON.stringify({ status: 'FINALIZED' }) });
const rel = await api(`${base}/sites/${site}/releases?versionName=${ver.name}`, { method: 'POST', body: '{}' });
console.log(JSON.stringify({ released: rel.name, version: ver.name, files: files.size, uploaded: need.size, url: `https://${site}.web.app` }));
