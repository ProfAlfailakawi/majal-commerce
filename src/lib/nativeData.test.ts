import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNativeData, isNativeApprovalPane, requestApprovalPane, takePendingApprovalPane, isNativeId, nativeRequestHeaders, NATIVE_ACTION_NAMES } from '../native/nativeData';

test('زائر: لا حساب ولا دور ولا تجريبي', () => {
  const d = buildNativeData({ accountId: null, role: 'CONSUMER', authenticated: false, demo: true });
  assert.equal(d.account, null);
  assert.equal(d.authenticated, false);
  assert.equal(d.role, null);
  assert.equal(d.demo, false);
});

test('حساب داخل: المعرّف والدور والنوع فقط، بلا بريد ولا رمز', () => {
  const d = buildNativeData({ accountId: 'usr_1', role: 'HOST_OWNER', accountType: 'STANDARD', authenticated: true });
  assert.deepEqual(Object.keys(d).sort(), ['account', 'accountType', 'authenticated', 'demo', 'locale', 'role', 'v']);
  assert.equal(d.account, 'usr_1');
  assert.equal(d.role, 'HOST_OWNER');
});

test('داخل بلا معرّف يُعدّ زائراً', () => {
  assert.equal(buildNativeData({ accountId: '', authenticated: true }).authenticated, false);
});

test('الأفعال مغلقة وتقبل معرّفات سليمة فقط', () => {
  assert.deepEqual([...NATIVE_ACTION_NAMES], ['refresh', 'openDrop', 'openPassport', 'openApprovals']);
  assert.equal(isNativeId('lch_seed-0001'), true);
  assert.equal(isNativeId('a b'), false);
  assert.equal(isNativeId("x'); alert(1);//"), false);
  assert.equal(isNativeId(''), false);
  assert.equal(isNativeId(42), false);
});

test('ترويسة CSRF تُضاف إن وُجد الرمز فقط', () => {
  assert.deepEqual(nativeRequestHeaders('abc'), { 'X-CSRF-Token': 'abc' });
  assert.deepEqual(nativeRequestHeaders(''), {});
});

test('أقسام الاعتمادات التي تفتحها الشاشة الأصلية قائمة مغلقة', () => {
  assert.equal(isNativeApprovalPane('CAMPAIGNS'), true);
  assert.equal(isNativeApprovalPane('DIRECTORY'), true);
  assert.equal(isNativeApprovalPane('campaigns'), false);
  assert.equal(isNativeApprovalPane('SETTLEMENTS'), false);
  assert.equal(isNativeApprovalPane(7), false);
});

test('القسم المطلوب ينتظر حتى تقرأه اللوحة مرة واحدة', () => {
  assert.equal(takePendingApprovalPane(), null);
  assert.equal(requestApprovalPane('SETTLEMENTS'), false);
  assert.equal(takePendingApprovalPane(), null);
  assert.equal(requestApprovalPane('CAMPAIGNS'), true);
  assert.equal(takePendingApprovalPane(), 'CAMPAIGNS');
  assert.equal(takePendingApprovalPane(), null);
});
