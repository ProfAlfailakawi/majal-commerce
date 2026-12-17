import test from 'node:test';
import assert from 'node:assert/strict';
import { surfaceAfterRestore } from '../native/coldLaunch';
import { clearNativeSections, requestNativeSection, takePendingSection } from '../native/nativeSections';

test('cold launch: the chosen section survives session restoration only when the account may open it', () => {
  assert.equal(surfaceAfterRestore('CONSUMER', 'ADMIN', () => true), 'CONSUMER');
  assert.equal(surfaceAfterRestore(null, 'ADMIN', () => true), 'ADMIN');
  assert.equal(surfaceAfterRestore('SUPER_ADMIN', 'CREATOR', () => false), 'CREATOR');
});

test('cold launch: a requested portal tab waits through restoration and is dropped on a later account change', () => {
  requestNativeSection('ADMIN', 'AUDIT', () => {});
  clearNativeSections({ keepRequest: true });
  assert.equal(takePendingSection('ADMIN'), 'AUDIT');
  requestNativeSection('ADMIN', 'AUDIT', () => {});
  clearNativeSections();
  assert.equal(takePendingSection('ADMIN'), null);
});
