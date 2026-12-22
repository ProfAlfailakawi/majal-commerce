import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/* Phone layout and plain statements at the two places a person commits: ordering and signing. */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the header demo shortcut leaves the phone header to the brand, and the entry stays reachable by name', () => {
  const navbar = read('components/Navbar.tsx');
  const button = navbar.slice(navbar.indexOf('enterDemoMode()'));
  assert.match(button.slice(0, 600), /className="max-sm:hidden /);
  assert.match(read('components/public/PublicLanding.tsx'), /<DemoEntryButton/);
  assert.match(read('components/common/AuthModal.tsx'), /<DemoEntryButton/);
});

test('secondary sections fold on phones only, and none of them is removed', () => {
  const fold = read('components/common/PhoneFold.tsx');
  assert.match(fold, /if \(!usePhoneWidth\(\)\) return <>\{children\}<\/>/);
  assert.match(fold, /<details/);
  const host = read('components/host/HostPortal.tsx');
  for (const section of ['ProductDiscovery', 'DigitalTwinPanel', 'LaunchWarRoom']) {
    assert.match(host, new RegExp(`<PhoneFold[^\\n]*<${section}`), section);
  }
  const market = read('components/consumer/ConsumerDashboard.tsx');
  assert.match(market, /launches\.slice\(0, launchesInView\)/);
  assert.match(market, /launches\.slice\(launchesInView\)/);
  assert.match(read('components/jobs/KuwaitiJobs.tsx'), /<PhoneFold/);
});

test('without a payment provider the order form says so and offers no pay button', () => {
  const form = read('components/consumer/DropCheckout.tsx');
  assert.match(form, /const paymentOff = options\?\.paymentAvailable === false;/);
  const off = form.indexOf(') : paymentOff ? (');
  assert.ok(off > 0 && off < form.indexOf('<button type="submit"'), 'the unavailable state comes before the submit button');
  assert.match(form, /الدفع غير متاح بعد/);
});

test('the signing form says the signature is not legally binding yet, before the name and the agreement', () => {
  const contract = read('components/common/ContractModal.tsx');
  const note = contract.indexOf('وليس توقيعًا ملزمًا قانونيًا بعد');
  assert.ok(note > 0 && note < contract.indexOf('الاسم القانوني الكامل للتوقيع') && note < contract.indexOf('agree_terms'));
});

test('on the desktop the column ends where the header ends, and every portal marks its open tab in one colour', () => {
  const css = read('index.css');
  assert.match(css, /--mj-side-end: calc\(var\(--mj-side-edge\) - 2rem\);/);
  assert.match(css, /\.majal-shell > main \{ margin-inline: var\(--mj-side-space\) var\(--mj-side-end\); min-width: 0; \}/);
  assert.match(read('components/admin/SuperAdminDashboard.tsx'), /<SurfaceTabs[\s\S]*?tone="gold"/);
});
