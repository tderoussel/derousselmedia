// Runs after `astro build` (see package.json).
//
// Cloudflare Pages refuses to deploy any single file over 25 MiB, and one such
// file fails the WHOLE deploy: the live site stays frozen on its last version
// and every later CMS edit fails to go live too. The CMS blocks uploads over
// 25 MB on its video and thumbnail fields; this is the safety net for anything
// that gets past it. It removes the oversized file from the build output and
// prints a warning (shown as an annotation on the GitHub Actions run), so the
// rest of the site still deploys. The Videography Work section already leaves
// out a video whose file is too big (src/lib/video.ts), so no broken player shows.
//
// Keep LIMIT in sync with MAX_FILE_BYTES in src/lib/video.ts.

import { readdirSync, statSync, unlinkSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const LIMIT = 25 * 1024 * 1024; // 25 MiB
const dist = fileURLToPath(new URL('../dist/', import.meta.url));

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (entry.isFile()) yield path;
  }
}

let removed = 0;
for (const path of files(dist)) {
  const { size } = statSync(path);
  if (size > LIMIT) {
    unlinkSync(path);
    removed += 1;
    const mb = (size / 1048576).toFixed(1);
    console.warn(`::warning title=File too big for the site::Left out /${relative(dist, path)} (${mb} MB). Cloudflare Pages takes files up to 25 MB; host it on YouTube or Vimeo instead.`);
  }
}
console.log(`prune-oversize: ${removed === 0 ? 'every file is under 25 MB' : `left out ${removed} file(s) over 25 MB`}.`);
