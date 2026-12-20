import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { GLISSE_STYLE_HASH_FALLBACK, glisseStyleHashSource, inlineStyleHashSources } from './csp-style';

test('every inline <style> block of index.html gets a sha256 source', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const hashes = inlineStyleHashSources(html);
  const blocks = [...html.matchAll(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/gi)];
  assert.ok(blocks.length >= 1);
  for (const b of blocks) assert.ok(hashes.includes(`'sha256-${createHash('sha256').update(b[1]).digest('base64')}'`));
  assert.equal(inlineStyleHashSources('<p>none</p>'), '');
});

test('glisse runtime stylesheet hash matches the pinned fallback (update both if glisse is bumped)', () => {
  assert.equal(glisseStyleHashSource(), ` 'sha256-${GLISSE_STYLE_HASH_FALLBACK}'`);
  assert.equal(glisseStyleHashSource('/nonexistent'), ` 'sha256-${GLISSE_STYLE_HASH_FALLBACK}'`);
});
