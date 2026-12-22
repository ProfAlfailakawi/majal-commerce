import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// The server and the CDN keep the deck's scripts and styles for an hour or more, and the page itself not at all.
// A link without the file's own hash would pair a new page with an old script and break the layout.
test('the partner deck links every script and style by the hash of its content', () => {
  const html = readFileSync('public/presentation/majal-deck.html', 'utf8');
  const links = [...html.matchAll(/(?:src|href)="(\/presentation\/[\w.-]+\.(?:js|css))(?:\?v=([0-9a-f]+))?"/g)];
  assert.equal(links.length, 3);
  for (const [, file, version] of links) {
    assert.equal(version, createHash('sha256').update(readFileSync(`public${file}`)).digest('hex').slice(0, 10), file);
  }
});
