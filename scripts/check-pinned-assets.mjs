// Checks the pinned server assets (2026-11-30): every file in src/assets/fonts/pinned.json exists with the pinned size
// and SHA-256. Run before every build (npm run build, and scripts/e2e/run-on-test-project.mjs) and by the tests.
// Exit 1 on any difference (a changed or missing font never ships).
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'assets', 'fonts');
export function checkPinnedAssets() {
  const pin = JSON.parse(fs.readFileSync(path.join(DIR, 'pinned.json'), 'utf8'));
  const problems = [];
  for (const f of pin.files) {
    const p = path.join(DIR, f.file);
    if (!fs.existsSync(p)) { problems.push(`${f.file}: missing`); continue; }
    const b = fs.readFileSync(p);
    const sha = crypto.createHash('sha256').update(b).digest('hex');
    if (b.length !== f.bytes || sha !== f.sha256) problems.push(`${f.file}: ${b.length} bytes, sha256 ${sha} (pinned ${f.bytes}, ${f.sha256})`);
    if (f.licence && !pin.files.some((x) => x.file === f.licence)) problems.push(`${f.file}: its licence file is not pinned`);
  }
  return { files: pin.files.length, problems };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = checkPinnedAssets();
  if (r.problems.length) { console.error(`Pinned assets: REFUSED\n  ${r.problems.join('\n  ')}`); process.exit(1); }
  console.log(`Pinned assets: ${r.files} files match their SHA-256.`);
}
