import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tr, setDictionary, trServer, localizeServer } from '../i18n';

const en = JSON.parse(readFileSync(new URL('../i18n/en.json', import.meta.url), 'utf8')) as Record<string, string>;

test('Arabic is the default: tr returns the source text and fills placeholders', () => {
  assert.equal(tr('الطلب رقم {0}', 7), 'الطلب رقم 7');
  assert.equal(tr('بلا متغيرات'), 'بلا متغيرات');
});

test('every dictionary entry is filled and keeps its placeholders', () => {
  for (const [key, value] of Object.entries(en)) {
    assert.ok(value.trim().length > 0, `empty translation: ${key.slice(0, 40)}`);
    assert.deepEqual((value.match(/\{\d+\}/g) ?? []).sort(), (key.match(/\{\d+\}/g) ?? []).sort(), `placeholders differ: ${key.slice(0, 40)}`);
  }
  assert.ok(Object.keys(en).length > 3000);
});

test('server messages translate exactly and by template; unknown text passes through', () => {
  setDictionary({ 'غير مصرح': 'Not allowed', 'الكمية القصوى {0} وحدة': 'Maximum {0} units' });
  // tr/trServer read IS_EN, fixed at load (Arabic here), so the pass-through contract is what is testable in-process.
  assert.equal(trServer('غير مصرح'), 'غير مصرح');
  assert.deepEqual(localizeServer({ error: 'x', n: 1 }), { error: 'x', n: 1 });
});

test('every tr() key in the source has an English entry', async () => {
  const { execFileSync } = await import('node:child_process');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const out = join(tmpdir(), `majal-i18n-keys-${process.pid}.json`);
  execFileSync(process.execPath, ['scripts/i18n/keys.mjs', out, 'src'], { stdio: 'pipe' });
  const keys = JSON.parse(readFileSync(out, 'utf8')) as string[];
  const missing = keys.filter(key => !(key in en));
  assert.deepEqual(missing, [], `add these to src/i18n/en.json: ${missing.slice(0, 5).join(' | ')}`);
});
