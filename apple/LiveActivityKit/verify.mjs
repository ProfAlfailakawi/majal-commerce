#!/usr/bin/env node
// LiveActivityKit drift check. `node verify.mjs` | `--write` | `--against <other copy>`
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export function manifestOf(root) {
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (name.startsWith('.') || name === 'MANIFEST.sha256' || name === 'Package.resolved') continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else files.push(relative(root, path).split('\\').join('/'));
    }
  };
  walk(root);
  return files.sort().map((f) => `${createHash('sha256').update(readFileSync(join(root, f))).digest('hex')}  ${f}`).join('\n') + '\n';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = join(here, 'MANIFEST.sha256');
  if (process.argv.includes('--write')) writeFileSync(manifest, manifestOf(here));
  else {
    const at = process.argv.indexOf('--against');
    const expected = at > -1 ? manifestOf(resolve(process.argv[at + 1])) : readFileSync(manifest, 'utf8');
    if (manifestOf(here) !== expected) {
      console.error('LiveActivityKit has drifted from', at > -1 ? process.argv[at + 1] : 'MANIFEST.sha256');
      process.exit(1);
    }
    console.log('LiveActivityKit matches.');
  }
}
