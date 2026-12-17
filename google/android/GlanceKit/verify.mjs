#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export function manifestOf(root) {
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      // Gradle writes generated classes, manifests, and reports here. They are ignored by Git
      // and must not make the checked-in source manifest appear to drift after a local build.
      if (name.startsWith('.') || name === 'build' || name === 'MANIFEST.sha256') continue;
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
  else if (manifestOf(here) !== readFileSync(manifest, 'utf8')) {
    console.error('Android GlanceKit differs from MANIFEST.sha256');
    process.exit(1);
  } else console.log('Android GlanceKit matches.');
}
