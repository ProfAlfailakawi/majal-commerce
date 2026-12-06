import test from 'node:test';
import assert from 'node:assert/strict';
import { clearNativeSections, getNativeSections, parseSectionId, registerNativeSections, releaseNativeSections, requestNativeSection, sectionId, takePendingSection } from '../native/nativeSections';

const tabs = [{ id: 'HOME', label: 'الرئيسية' }, { id: 'DEALS', label: 'تعاوناتي', count: 3 }];

test('أقسام البوابة تُنشر بمعرّفات «مساحة:قسم» ورموز معروفة', () => {
  clearNativeSections();
  registerNativeSections('CREATOR', 'مساحة المبدع', tabs, 'HOME', () => {});
  const e = getNativeSections('CREATOR')!;
  assert.deepEqual(e.items.map(i => i.id), ['CREATOR:HOME', 'CREATOR:DEALS']);
  assert.equal(e.items[0].symbol, 'house');
  assert.deepEqual(parseSectionId(sectionId('HOST', 'WAR_ROOM')), { surface: 'HOST', tab: 'WAR_ROOM' });
  assert.equal(parseSectionId('CREATOR'), null);
});

test('البوابة المعروضة تفتح القسم فورًا دون تبديل المساحة', () => {
  clearNativeSections();
  let opened = ''; let switched = 0;
  registerNativeSections('HOST', 'مساحة المنشأة', [{ id: 'OVERVIEW', label: 'الرئيسية' }, { id: 'TEAM', label: 'الفريق' }], 'OVERVIEW', t => { opened = t; });
  requestNativeSection('HOST', 'TEAM', () => { switched++; });
  assert.equal(opened, 'TEAM'); assert.equal(switched, 0);
});

test('بوابة غير معروضة: يُبدَّل السطح ويُحفظ الطلب لتأخذه البوابة عند تركيبها مرة واحدة', () => {
  clearNativeSections();
  registerNativeSections('ADMIN', 'مركز العمليات', [{ id: 'OVERVIEW', label: 'نظرة' }, { id: 'AUDIT', label: 'سجل' }], 'OVERVIEW', () => {});
  releaseNativeSections('ADMIN');
  let switched = 0;
  requestNativeSection('ADMIN', 'AUDIT', () => { switched++; });
  assert.equal(switched, 1);
  assert.equal(takePendingSection('SUPPLIER'), null);
  assert.equal(takePendingSection('ADMIN'), 'AUDIT');
  assert.equal(takePendingSection('ADMIN'), null);
});

test('تبديل الحساب ينسى أقسام ما غادر الشاشة ويُبقي البوابة المعروضة', () => {
  clearNativeSections();
  registerNativeSections('CREATOR', 'مساحة المبدع', tabs, 'HOME', () => {});
  registerNativeSections('ADMIN', 'مركز العمليات', [{ id: 'OVERVIEW', label: 'نظرة' }], 'OVERVIEW', () => {});
  releaseNativeSections('ADMIN');
  clearNativeSections();
  assert.ok(getNativeSections('CREATOR'));
  assert.equal(getNativeSections('ADMIN'), null);
});
