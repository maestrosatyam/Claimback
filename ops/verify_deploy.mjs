// Verifies that the live site serves the same built assets as ./dist (run after `npm run build` and deploy).
// Usage: node ops/verify_deploy.mjs URL
import { readFileSync, readdirSync } from 'node:fs';
const base = process.argv[2]; if (!base) { console.error('usage: node ops/verify_deploy.mjs <url>'); process.exit(2); }
const local = readFileSync('dist/index.html', 'utf8').match(/assets\/[^"']+\.(?:js|css)/g)?.sort() ?? [];
const live = (await (await fetch(base + '/', { cache: 'no-store' })).text()).match(/assets\/[^"']+\.(?:js|css)/g)?.sort() ?? [];
const same = JSON.stringify(local) === JSON.stringify(live);
console.log(JSON.stringify({ same, local, live, distFiles: readdirSync('dist/assets').length }));
process.exit(same ? 0 : 1);
