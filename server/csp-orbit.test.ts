import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const cspSrc = readFileSync(new URL('./csp-style.ts', import.meta.url), 'utf8');
const csp = /MAIN_CSP = "([^"]+)"/.exec(cspSrc)?.[1] ?? '';
const directive = (name: string) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(name + ' ')) ?? '';

test('CSP connect-src allows the ORBIT sensor origin and script-src stays self-only', () => {
  assert.match(directive('connect-src'), /(^| )https:\/\/orbitq8\.web\.app( |$)/);
  assert.equal(directive('script-src'), "script-src 'self'");
});

test('index.html loads the self-hosted ORBIT sensor', () => {
  assert.match(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /<script src="\/orbit-sensor\.js" async><\/script>\s*<\/body>/);
});

test('CSP: <style> elements are hash-pinned, no unsafe-inline outside style attributes', () => {
  assert.doesNotMatch(directive('style-src'), /unsafe-inline/);
  assert.doesNotMatch(directive('style-src-elem'), /unsafe-inline/);
  assert.equal(directive('style-src-attr'), "style-src-attr 'unsafe-inline'");
});
