// تشغيل الاختبارات:  node tests/storage.test.mjs
import assert from 'node:assert/strict';
import { emptyState, addRound, closeRound } from '../js/engine.js';
import {
  loadState, saveState, exportPayload, parseBackup, restoreBackup, undoRestore,
  markBackedUp, loadMeta, storageAvailable,
} from '../js/storage.js';

const TODAY = '2026-12-06';
let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failures.push(name); console.log(`  ✗ ${name}\n    ${e.message}`); }
}

function fakeStorage({ failOn } = {}) {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (failOn && failOn(k, v)) throw new Error('quota'); m.set(k, String(v)); },
    removeItem: (k) => m.delete(k),
    _map: m,
  };
}

function sample() {
  let s = addRound(emptyState(), { amount: 100000, rate: 10000, payDate: '2026-01-01', months: 6 });
  s = closeRound(s, s.rounds[0].id, { amount: 200000, date: '2026-03-01' });
  return addRound(s, { amount: 150000, rate: 5000, payDate: '2026-03-05', months: 3, note: '<b>ملاحظة</b>' });
}

console.log('التخزين والنسخ الاحتياطي:');

test('الحفظ ثم التحميل يعيد البيانات نفسها', () => {
  const st = fakeStorage();
  saveState(st, sample());
  const { state, problems } = loadState(st, TODAY);
  assert.deepEqual(problems, []);
  assert.deepEqual(state, sample().rounds ? JSON.parse(st.getItem('wahid-investments:data')) : null);
});

test('التصدير ثم الاستعادة مطابقة تمامًا', () => {
  const s = sample();
  const parsed = parseBackup(exportPayload(s, TODAY), TODAY);
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.data, JSON.parse(JSON.stringify(s)));
});

test('ملف تالف يُرفض', () => {
  assert.equal(parseBackup('{not json', TODAY).ok, false);
  assert.equal(parseBackup('{"app":"wahid-investments","data":{"version":1}}', TODAY).ok, false);
});

test('الاستعادة تحفظ نسخة سابقة ويمكن التراجع عنها', () => {
  const st = fakeStorage();
  saveState(st, emptyState());
  const s = sample();
  assert.ok(restoreBackup(st, s).ok);
  assert.equal(JSON.parse(st.getItem('wahid-investments:data')).rounds.length, 2);
  const undo = undoRestore(st, TODAY);
  assert.ok(undo.ok);
  assert.equal(JSON.parse(st.getItem('wahid-investments:data')).rounds.length, 0);
});

test('فشل الحفظ أثناء الاستعادة يبقي البيانات السابقة', () => {
  const st = fakeStorage();
  saveState(st, emptyState());
  const before = st.getItem('wahid-investments:data');
  st.setItem = ((orig) => (k, v) => { if (k === 'wahid-investments:data' && v.includes('"rounds":[{')) throw new Error('quota'); orig(k, v); })(st.setItem);
  const res = restoreBackup(st, sample());
  assert.equal(res.ok, false);
  assert.equal(st.getItem('wahid-investments:data'), before);
});

test('عدّاد التغييرات وتاريخ آخر نسخة', () => {
  const st = fakeStorage();
  saveState(st, emptyState());
  saveState(st, emptyState());
  assert.equal(loadMeta(st).changesSinceBackup, 2);
  markBackedUp(st, TODAY);
  assert.equal(loadMeta(st).changesSinceBackup, 0);
  assert.equal(loadMeta(st).lastBackup, TODAY);
});

test('اكتشاف تعذر التخزين', () => {
  assert.equal(storageAvailable(fakeStorage({ failOn: () => true })), false);
  assert.equal(storageAvailable(fakeStorage()), true);
});

test('فشل تحديث عدّاد التذكير لا يلغي حفظ السجل', () => {
  const st = fakeStorage({ failOn: (k) => k.endsWith(':meta') });
  const data = sample();
  const ok = saveState(st, data);
  assert.equal(ok, false);
  const loaded = loadState(st, TODAY);
  assert.deepEqual(loaded.state, data);
  assert.equal(loaded.problems.length, 0);
});

test('فشل حفظ السجل نفسه يرمي خطأ ولا يغيّر البيانات السابقة', () => {
  const st = fakeStorage();
  const first = sample();
  saveState(st, first);
  const bad = fakeStorage({ failOn: (k) => k.endsWith(':data') });
  for (const [k, v] of st._map) bad._map.set(k, v);
  assert.throws(() => saveState(bad, emptyState()));
  assert.deepEqual(loadState(bad, TODAY).state, first);
});

test('نسخة فيها عناصر فارغة تُرفض برسالة ولا تغيّر البيانات', () => {
  const st = fakeStorage();
  const data = sample();
  saveState(st, data);
  const text = JSON.stringify({ app: 'wahid-investments', data: { version: 1, seq: 3, rounds: [null], outflows: [] } });
  const parsed = parseBackup(text, TODAY);
  assert.equal(parsed.ok, false);
  assert.ok(parsed.problems.length > 0);
  assert.deepEqual(loadState(st, TODAY).state, data);
});

test('بيانات محفوظة تالفة عند بدء التطبيق: تُقفل ولا تُستبدل', () => {
  const KEY = 'wahid-investments:data';
  for (const raw of ['{غير صالح', JSON.stringify({ version: 1, seq: 1, rounds: [null], outflows: [] }), JSON.stringify({ version: 1, seq: 1, rounds: 'x', outflows: [] })]) {
    const st = fakeStorage();
    st._map.set(KEY, raw);
    const loaded = loadState(st, TODAY);
    assert.equal(loaded.locked, true);
    assert.equal(loaded.raw, raw);
    assert.ok(loaded.problems.length > 0);
    assert.deepEqual(loaded.state, emptyState());
    assert.equal(st._map.get(KEY), raw); // لم يُمس النص الأصلي
  }
});

test('الاستعادة فوق بيانات تالفة تحفظ النص التالف في النسخة السابقة', () => {
  const st = fakeStorage();
  st._map.set('wahid-investments:data', '{تالف');
  const data = sample();
  assert.equal(restoreBackup(st, data).ok, true);
  assert.equal(st._map.get('wahid-investments:previous'), '{تالف');
  assert.equal(loadState(st, TODAY).locked, false);
  // التراجع إلى نسخة تالفة يُرفض ولا يغيّر البيانات
  assert.equal(undoRestore(st, TODAY).ok, false);
  assert.deepEqual(loadState(st, TODAY).state, data);
});

test('بيانات غير متوازنة لكن سليمة البنية: تُعرض ولا تُقفل', () => {
  const st = fakeStorage();
  let s = addRound(emptyState(), { amount: 100000, rate: 0, payDate: '2026-01-01', months: 1 });
  s = { ...s, seq: 2, outflows: [{ id: 'o2', seq: 2, amount: 50000, date: '2026-01-02', note: '' }] };
  st._map.set('wahid-investments:data', JSON.stringify(s));
  const loaded = loadState(st, TODAY);
  assert.equal(loaded.locked, false);
  assert.ok(loaded.problems.length > 0);
  assert.equal(loaded.state.rounds.length, 1);
});

console.log(`\nالنتيجة: ${passed} ناجح، ${failures.length} فاشل`);
if (failures.length) process.exit(1);
