// تشغيل الاختبارات:  node tests/engine.test.mjs
import assert from 'node:assert/strict';
import {
  emptyState, compute, addRound, closeRound, addOutflow, deleteRound, updateRound,
  validateRoundInput, validateCloseInput, fullCheck, impactOf, checkStateShape, positionAt,
  splitFunding, MAX_AMOUNT, MAX_RATE, netStatus,
} from '../js/engine.js';
import { addMonths, diffDays } from '../js/dates.js';
import { parseMoney, parseRate, expectedProfit, formatMoney } from '../js/money.js';

const TODAY = '2026-12-06';
const R = (n) => n * 100; // ريال إلى هللات
let passed = 0;
const failures = [];

function test(name, fn) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failures.push(name); console.log(`  ✗ ${name}\n    ${e.message}`); }
}

// يبني حالة من قائمة أحداث بسيطة، ويرجع الحالة ومعرفات الجولات بالترتيب.
function build(steps) {
  let s = emptyState();
  const ids = [];
  for (const st of steps) {
    if (st.open) {
      s = addRound(s, { amount: R(st.open), rate: st.rate ?? 10000, payDate: st.date, months: st.months ?? 6 });
      ids.push(s.rounds[s.rounds.length - 1].id);
    } else if (st.close !== undefined) {
      s = closeRound(s, ids[st.round], { amount: R(st.close), date: st.date });
    } else if (st.out) {
      s = addOutflow(s, { amount: R(st.out), date: st.date });
    }
  }
  return { s, ids };
}

function expectTotals(state, expected) {
  const res = compute(state, TODAY);
  assert.ok(res.ok, 'أخطاء: ' + JSON.stringify(res.errors));
  const t = res.totals;
  // معادلة التوازن في كل حالة
  assert.equal(t.personal + t.realized, t.current + t.balance + t.out, 'معادلة التوازن');
  for (const [k, v] of Object.entries(expected)) {
    assert.equal(t[k], R(v), `${k}: المتوقع ${v} والناتج ${t[k] / 100}`);
  }
  return res;
}

const BASIC = [
  { open: 1000, date: '2026-01-01' },
  { round: 0, close: 2000, date: '2026-03-01' },
  { open: 1000, date: '2026-03-05' },
  { round: 1, close: 3000, date: '2026-06-01' },
  { open: 1500, date: '2026-06-05' },
];

console.log('حالات الوثيقة:');

test('1. المثال الأساسي', () => {
  const { s } = build(BASIC);
  expectTotals(s, { personal: 1000, realized: 3000, balance: 2500, current: 1500, exposed: 0, surplus: 1500, openFromReturns: 1500, openFromPocket: 0 });
});

test('2. خسارة جزئية', () => {
  const { s } = build([
    { open: 1000, date: '2026-01-01' },
    { round: 0, close: 800, date: '2026-03-01' },
    { open: 500, date: '2026-03-05' },
  ]);
  const res = expectTotals(s, { personal: 1000, realized: -200, balance: 300, current: 500, exposed: 700, surplus: 0, losses: 200 });
  assert.equal(res.rounds[0].result, R(-200));
});

test('3. خسارة كاملة', () => {
  const { s } = build([{ open: 1000, date: '2026-01-01' }, { round: 0, close: 0, date: '2026-03-01' }]);
  expectTotals(s, { realized: -1000, exposed: 1000, balance: 0 });
});

test('4. إنفاق من المردود', () => {
  const { s } = build([
    { open: 5000, date: '2026-01-01' },
    { round: 0, close: 10000, date: '2026-03-01' },
    { out: 6000, date: '2026-03-10' },
    { open: 8000, date: '2026-03-15' },
  ]);
  expectTotals(s, { personal: 9000, realized: 5000, balance: 0, out: 6000, current: 8000, exposed: 3000, openFromReturns: 4000, openFromPocket: 4000 });
});

test('5. جولات متزامنة', () => {
  const { s } = build([
    { open: 1000, date: '2026-01-01' },
    { open: 1000, date: '2026-02-01' },
    { round: 0, close: 2000, date: '2026-03-01' },
    { open: 1500, date: '2026-03-05' },
  ]);
  expectTotals(s, { personal: 2000, realized: 1000, current: 2500, balance: 500, exposed: 1500, openFromReturns: 1500, openFromPocket: 1000 });
});

test('6. جولتان من مردود واحد دون احتساب سحب', () => {
  const { s } = build([
    { open: 1000, date: '2026-01-01' },
    { round: 0, close: 2000, date: '2026-03-01' },
    { open: 500, date: '2026-03-05' },
    { open: 1500, date: '2026-03-06' },
  ]);
  expectTotals(s, { personal: 1000, balance: 0, current: 2000, out: 0, openFromReturns: 2000 });
});

test('7. إعادة استثمار الربح كاملًا', () => {
  const { s } = build([
    { open: 1000, date: '2026-01-01' },
    { round: 0, close: 3000, date: '2026-03-01' },
    { open: 2500, date: '2026-03-05' },
  ]);
  expectTotals(s, { balance: 500, exposed: 500, realized: 2000, surplus: 0, openFromReturns: 2500 });
});

test('8. إغلاق وفتح في اليوم نفسه', () => {
  const { s } = build([
    { open: 1000, date: '2026-01-01' },
    { round: 0, close: 2000, date: '2026-03-01' },
    { open: 2000, date: '2026-03-01' },
  ]);
  expectTotals(s, { personal: 1000, openFromReturns: 2000, openFromPocket: 0 });
});

test('9. حوالة تصل بعد فتح جولة لا تموّلها', () => {
  const { s } = build([
    { open: 1000, date: '2026-01-01' },
    { open: 1000, date: '2026-03-05' },
    { round: 0, close: 2000, date: '2026-03-10' },
  ]);
  expectTotals(s, { personal: 2000, openFromPocket: 1000, openFromReturns: 0, balance: 2000 });
});

test('10. تعديل حوالة جولة سابقة', () => {
  const { s, ids } = build(BASIC);
  const s2 = closeRound(s, ids[0], { amount: R(1800), date: '2026-03-01' });
  expectTotals(s2, { realized: 2800, balance: 2300, exposed: 0, surplus: 1300, personal: 1000 });
  const impact = impactOf(compute(s, TODAY), compute(s2, TODAY));
  assert.ok(impact.some((c) => c.key === 'balance' && c.from === R(2500) && c.to === R(2300)));
});

test('11. حذف جولة وسطى', () => {
  const { s, ids } = build(BASIC);
  const s2 = deleteRound(s, ids[1]);
  expectTotals(s2, { personal: 1000, realized: 1000, balance: 500, current: 1500, exposed: 500 });
});

test('12. مبلغ خارج أكبر من الرصيد يُكتشف', () => {
  const { s } = build([
    { open: 1000, date: '2026-01-01' },
    { round: 0, close: 300 + 1000 - 1000, date: '2026-03-01' },
    { out: 500, date: '2026-03-02' },
  ]);
  const res = compute(s, TODAY);
  assert.equal(res.ok, false);
  assert.equal(res.errors[0].code, 'outflow_exceeds_balance');
});

test('13. التواريخ ونهاية الشهر', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2028-02-29', 12), '2029-02-28');
  assert.equal(addMonths('2026-11-30', 3), '2027-02-28');
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
  assert.equal(diffDays('2026-03-01', '2026-03-11'), 10);
  // الاستحقاق 1 مارس 2026: جولة دفعت 1 سبتمبر 2025 لمدة 6 أشهر
  const base = { amount: R(1000), rate: 10000, payDate: '2025-09-01', months: 6 };
  let s = addRound(emptyState(), base);
  const id = s.rounds[0].id;
  let r = compute(s, '2026-03-11').rounds[0];
  assert.equal(r.dueDate, '2026-03-01');
  assert.equal(r.status, 'overdue');
  assert.equal(r.overdueDays, 10);
  r = compute(closeRound(s, id, { amount: R(2000), date: '2026-03-05' }), '2026-12-01').rounds[0];
  assert.equal(r.overdueDays, 4); assert.equal(r.earlyDays, 0);
  r = compute(closeRound(s, id, { amount: R(2000), date: '2026-03-01' }), '2026-12-01').rounds[0];
  assert.equal(r.overdueDays, 0); assert.equal(r.earlyDays, 0);
  r = compute(closeRound(s, id, { amount: R(2000), date: '2026-02-25' }), '2026-12-01').rounds[0];
  assert.equal(r.earlyDays, 4); assert.equal(r.overdueDays, 0);
  r = compute(s, '2026-02-20').rounds[0];
  assert.equal(r.status, 'active'); assert.equal(r.remainingDays, 9);
});

test('14. المدخلات العربية والكسور', () => {
  assert.equal(parseMoney('١٬٥٠٠'), 150000);
  assert.equal(parseMoney('1,500'), 150000);
  assert.equal(parseMoney('٠٫٥'), 50);
  assert.equal(parseMoney('12.345'), null);
  assert.equal(parseMoney('-5'), null);
  assert.equal(parseMoney('abc'), null);
  assert.equal(parseMoney(''), null);
  assert.equal(parseRate('١٠٠'), 10000);
  assert.equal(parseRate('12.5%'), 1250);
  assert.equal(parseMoney('0.1') + parseMoney('0.2'), 30);
  assert.equal(expectedProfit(R(1000), 1250), R(125));
  assert.equal(expectedProfit(333, 5000), 167); // 166.5 تُقرَّب إلى 167
  assert.equal(formatMoney(150000), '1,500 ريال');
  assert.equal(formatMoney(-20000), '−200 ريال');
  assert.equal(formatMoney(150050), '1,500.50 ريال');
});

test('15. فحص النسخة الاحتياطية', () => {
  const { s } = build(BASIC);
  const copy = JSON.parse(JSON.stringify(s));
  assert.ok(fullCheck(copy, TODAY).ok);
  assert.equal(fullCheck({ version: 99, seq: 0, rounds: [], outflows: [] }, TODAY).ok, false);
  assert.equal(fullCheck({ foo: 1 }, TODAY).ok, false);
  const bad = JSON.parse(JSON.stringify(s));
  bad.rounds[0].close.date = '2025-01-01';
  assert.equal(fullCheck(bad, TODAY).ok, false);
  const over = addOutflow(s, { amount: R(9999), date: '2026-06-10' });
  assert.equal(fullCheck(over, TODAY).ok, false);
});

console.log('حالات إضافية من المراجعة:');

test('16. استرداد كامل المردود ثم استثمار من الجيب', () => {
  const { s } = build([
    { open: 1000, date: '2026-01-01' },
    { round: 0, close: 2000, date: '2026-03-01' },
    { out: 2000, date: '2026-03-02' },
    { open: 1000, date: '2026-04-01' },
  ]);
  expectTotals(s, { personal: 2000, out: 2000, balance: 0, current: 1000, exposed: 0, openFromPocket: 1000, openFromReturns: 0 });
});

test('17. إغلاق ثم مبلغ خارج ثم جولة بعد أشهر', () => {
  const { s } = build([
    { open: 1000, date: '2026-01-01' },
    { round: 0, close: 2000, date: '2026-03-01' },
    { out: 1500, date: '2026-03-10' },
    { open: 1000, date: '2026-08-01' },
  ]);
  expectTotals(s, { personal: 1500, out: 1500, balance: 0, openFromReturns: 500, openFromPocket: 500, exposed: 0, surplus: 0 });
});

test('18. تعديل تاريخ جولة قديمة يغيّر مصدر تمويل جولة أحدث', () => {
  const { s, ids } = build([
    { open: 1000, date: '2026-01-01' },
    { round: 0, close: 2000, date: '2026-03-01' },
    { open: 1000, date: '2026-03-05' },
  ]);
  expectTotals(s, { openFromReturns: 1000, personal: 1000 });
  // تأخير الحوالة إلى ما بعد افتتاح الجولة الثانية
  const s2 = closeRound(s, ids[0], { amount: R(2000), date: '2026-03-20' });
  const res = expectTotals(s2, { openFromReturns: 0, openFromPocket: 1000, personal: 2000 });
  const before = compute(s, TODAY);
  assert.ok(impactOf(before, res).some((c) => c.key === 'personal'));
});

test('19. إضافة جولة بتاريخ سابق تعيد التصنيف دون تغيير المدخلات', () => {
  const { s } = build([
    { open: 1000, date: '2026-01-01' },
    { round: 0, close: 2000, date: '2026-03-01' },
    { open: 1500, date: '2026-04-01' },
  ]);
  expectTotals(s, { openFromReturns: 1500, personal: 1000 });
  const s2 = addRound(s, { amount: R(1000), rate: 5000, payDate: '2026-03-15', months: 3 });
  const res = expectTotals(s2, { personal: 1500 });
  const late = res.rounds.find((r) => r.payDate === '2026-04-01');
  assert.equal(late.amount, R(1500));
  assert.equal(late.funding.fromReturns, R(1000));
  assert.equal(late.funding.fromPocket, R(500));
});

test('20. التحقق من مدخلات الجولة والإغلاق', () => {
  assert.ok(validateRoundInput({ amount: 0, rate: 100, months: 6, payDate: '2026-01-01' }, TODAY).amount);
  assert.ok(validateRoundInput({ amount: 100, rate: 100, months: 61, payDate: '2026-01-01' }, TODAY).months);
  assert.ok(validateRoundInput({ amount: 100, rate: 100, months: 6, payDate: '2027-01-01' }, TODAY).payDate);
  assert.ok(validateRoundInput({ amount: 100, rate: 100, months: 6, payDate: '2026-02-30' }, TODAY).payDate);
  assert.deepEqual(validateRoundInput({ amount: 100, rate: 0, months: 1, payDate: '2026-01-01' }, TODAY), {});
  const round = { payDate: '2026-02-01' };
  assert.ok(validateCloseInput({ amount: 100, date: '2026-01-01' }, round, TODAY).date);
  assert.deepEqual(validateCloseInput({ amount: 0, date: '2026-02-01' }, round, TODAY), {});
});

test('21. تعديل مبلغ جولة مفتوحة يحدّث كل شيء', () => {
  const { s, ids } = build(BASIC);
  const s2 = updateRound(s, ids[2], { amount: R(3000), rate: 10000, payDate: '2026-06-05', months: 6 });
  expectTotals(s2, { current: 3000, balance: 1000, personal: 1000, openFromReturns: 3000, openFromPocket: 0 });
  const s3 = updateRound(s, ids[2], { amount: R(5000), rate: 10000, payDate: '2026-06-05', months: 6 });
  expectTotals(s3, { current: 5000, balance: 0, personal: 2000, openFromReturns: 4000, openFromPocket: 1000 });
});

console.log('الربح والخسارة كما وصفه المستخدم:');

test('22. السيناريو الحقيقي: سالب ما دام المال عند وحيد', () => {
  let s = addRound(emptyState(), { amount: 480000, rate: 1200, payDate: '2026-07-13', months: 3 });
  s = closeRound(s, s.rounds[0].id, { amount: 537602, date: '2026-11-21' });
  s = addRound(s, { amount: 1200000, rate: 3900, payDate: '2026-11-22', months: 4 });
  let t = compute(s, TODAY).totals;
  assert.equal(t.net, -1142398);
  assert.equal(t.capitalAtWahid, 1142398);
  assert.equal(t.profitAtWahid, 57602);
  assert.equal(t.current, 1200000);
  // إغلاق الجولة بالمردود المتوقع: يصبح موجبًا
  s = closeRound(s, s.rounds[1].id, { amount: 1668000, date: '2026-12-06' });
  t = compute(s, TODAY).totals;
  assert.equal(t.net, 525602);
  assert.equal(t.current, 0);
  // جولة جديدة بـ 3,000 من العوائد: ينقص الربح بقيمتها
  s = addRound(s, { amount: 300000, rate: 1000, payDate: '2026-12-06', months: 2 });
  t = compute(s, TODAY).totals;
  assert.equal(t.net, 225602);
  assert.equal(t.profitAtWahid, 300000);
  assert.equal(t.capitalAtWahid, 0);
});

test('23. الربح والخسارة مع خسارة جولة', () => {
  const { s } = build([
    { open: 1000, date: '2026-01-01' },
    { round: 0, close: 800, date: '2026-03-01' },
    { open: 500, date: '2026-03-05' },
  ]);
  const t = compute(s, TODAY).totals;
  assert.equal(t.net, R(-700));
  assert.equal(t.capitalAtWahid, R(500));
  assert.equal(t.profitAtWahid, 0);
});

test('24. المكونات تتطابق: أرباح الجولات = في اليد + عند وحيد', () => {
  const { s } = build(BASIC);
  const t = compute(s, TODAY).totals;
  assert.equal(t.net, R(1500));
  assert.equal(t.realized, t.surplus + t.profitAtWahid);
  assert.equal(compute(s, TODAY).lastRound.amount, R(1500));
});

test('25. التمويل من ثلاثة مصادر: خطتك القادمة بـ 20,000', () => {
  let s = addRound(emptyState(), { amount: 480000, rate: 1200, payDate: '2026-07-13', months: 3 });
  s = closeRound(s, s.rounds[0].id, { amount: 537602, date: '2026-11-21' });
  s = addRound(s, { amount: 1200000, rate: 3900, payDate: '2026-11-22', months: 4 });
  // الجولة الثانية: الحساب فيه 5,376.02؛ منها 576.02 أرباح و4,800 رأس مال مسترد، والباقي من الجيب.
  let res = compute(s, TODAY);
  const second = res.rounds[1].funding;
  assert.equal(second.fromProfit, 57602);
  assert.equal(second.fromCapital, 480000);
  assert.equal(second.fromPocket, 662398);
  s = closeRound(s, s.rounds[1].id, { amount: 1668000, date: '2026-12-06' });
  const pos = positionAt(s, '2026-12-06');
  assert.equal(pos.balance, 1668000);
  assert.equal(pos.profit, 525602);
  assert.equal(pos.capital, 1142398);
  s = addRound(s, { amount: 2000000, rate: 1000, payDate: '2026-12-06', months: 2 });
  res = compute(s, TODAY);
  const f = res.rounds[2].funding;
  assert.equal(f.fromProfit, 525602);
  assert.equal(f.fromCapital, 1142398);
  assert.equal(f.fromPocket, 332000);
  assert.equal(res.totals.net, -1474398);
  assert.equal(res.totals.capitalAtWahid, 1474398);
  assert.equal(res.totals.profitAtWahid, 525602);
});

test('26. جولة أصغر من الأرباح: من الأرباح بالكامل، ورأس المال يبقى في حسابك', () => {
  const f = splitFunding(R(3000), R(16680), 1142398, 0);
  assert.deepEqual(f, { fromProfit: R(3000), fromCapital: 0, fromPocket: 0, fromReturns: R(3000) });
  let s = addRound(emptyState(), { amount: R(1000), rate: 0, payDate: '2026-01-01', months: 1 });
  s = closeRound(s, s.rounds[0].id, { amount: R(1500), date: '2026-02-01' });
  s = addRound(s, { amount: R(300), rate: 0, payDate: '2026-02-02', months: 1 });
  const t = compute(s, TODAY).totals;
  assert.equal(t.profitInHand, R(200));
  assert.equal(t.capitalInHand, R(1000));
  assert.equal(t.balance, R(1200));
});

test('27. مثال المراجعة: مردود أُخرج كاملًا ثم جولة من الجيب', () => {
  const { s } = build([
    { open: 1000, date: '2026-01-01' },
    { round: 0, close: 2000, date: '2026-02-01' },
    { out: 2000, date: '2026-02-02' },
    { open: 1000, date: '2026-02-03' },
  ]);
  const res = compute(s, TODAY);
  assert.ok(res.ok);
  const f = res.rounds[1].funding;
  assert.equal(f.fromPocket, R(1000));
  assert.equal(f.fromProfit + f.fromCapital, 0);
  // الربح والخسارة: استلمت 2,000 ودفعت 2,000 = صفر
  assert.equal(res.totals.net, 0);
  // التقسيم الاقتصادي: رأس مالك رجع، فالمبلغ عند وحيد يعادل أرباحك
  assert.equal(res.totals.capitalAtWahid, 0);
  assert.equal(res.totals.profitAtWahid, R(1000));
});

test('28. خسارة كاملة ثم جولة جديدة', () => {
  const { s } = build([
    { open: 1000, date: '2026-01-01' },
    { round: 0, close: 0, date: '2026-02-01' },
    { open: 500, date: '2026-02-02' },
  ]);
  const res = compute(s, TODAY);
  assert.ok(res.ok);
  assert.equal(res.rounds[1].funding.fromPocket, R(500));
  assert.equal(res.totals.net, R(-1500));
  assert.equal(res.totals.allClosed, false);
  const t2 = compute(deleteRound(s, res.rounds[1].id), TODAY).totals;
  assert.equal(t2.allClosed, true);
  assert.equal(t2.net, R(-1000));
});

test('29. ملفات استعادة غير سليمة تُرفض دون تعطل', () => {
  const base = { version: 1, seq: 1 };
  const cases = [
    { ...base, rounds: [null], outflows: [] },
    { ...base, rounds: [], outflows: [null] },
    { ...base, rounds: ['نص'], outflows: [] },
    { ...base, rounds: [[1, 2]], outflows: [] },
    { ...base, rounds: [{ id: 'r1', seq: 1, name: '', note: '', amount: 100, rate: 0, months: 1, payDate: '2026-13-01', close: null }], outflows: [] },
    { ...base, rounds: [{ id: 'r1', seq: 1, name: '', note: '', amount: -5, rate: 0, months: 1, payDate: '2026-01-01', close: 'x' }], outflows: [] },
    { ...base, rounds: [{ id: 'r1', seq: 1, name: 'x'.repeat(61), note: '', amount: 100, rate: 0, months: 1, payDate: '2026-01-01', close: null }], outflows: [] },
    { ...base, rounds: [{ id: 'r1', seq: 1, name: '', note: '', amount: MAX_AMOUNT + 1, rate: 0, months: 1, payDate: '2026-01-01', close: null }], outflows: [] },
    [], 'نص', 42, null,
  ];
  for (const c of cases) {
    const problems = checkStateShape(c);
    assert.ok(problems.length > 0, JSON.stringify(c).slice(0, 80));
    const full = fullCheck(c, TODAY);
    assert.equal(full.ok, false);
  }
});

test('30. حدود المبالغ والنسب تمنع فقد الدقة', () => {
  const p = expectedProfit(MAX_AMOUNT, MAX_RATE);
  assert.ok(Number.isSafeInteger(MAX_AMOUNT * MAX_RATE + 5000));
  assert.equal(p, MAX_AMOUNT * 10);
  const e = validateRoundInput({ amount: MAX_AMOUNT + 1, rate: MAX_RATE + 1, months: 1, payDate: '2026-01-01' }, TODAY);
  assert.ok(e.amount && e.rate);
  const ok = validateRoundInput({ amount: MAX_AMOUNT, rate: MAX_RATE, months: 1, payDate: '2026-01-01' }, TODAY);
  assert.equal(Object.keys(ok).length, 0);
  // نصف هللة يُقرَّب للأعلى
  assert.equal(expectedProfit(1, 5000), 1);
  assert.equal(expectedProfit(1, 4999), 0);
});

test('31. معادلة التوازن ومجموع مصادر التمويل في كل الحالات', () => {
  const { s } = build(BASIC);
  const res = compute(s, TODAY);
  for (const r of res.rounds) {
    const f = r.funding;
    assert.equal(f.fromProfit + f.fromCapital + f.fromPocket, r.amount);
    assert.equal(f.fromReturns, f.fromProfit + f.fromCapital);
  }
  const t = res.totals;
  assert.equal(t.profitInHand + t.capitalInHand, t.balance);
  assert.equal(t.capitalAtWahid + t.profitAtWahid, t.current);
});

test('32. جملة البطاقة الرئيسية: خسارة فعلية مع رأس مال لم يرجع', () => {
  // جولة مغلقة بخسارة 200، وجولة مفتوحة بـ 500
  const { s } = build([
    { open: 1000, date: '2026-01-01' },
    { round: 0, close: 800, date: '2026-03-01' },
    { open: 500, date: '2026-03-05' },
  ]);
  const t = compute(s, TODAY).totals;
  assert.equal(t.net, R(-700));
  assert.deepEqual(netStatus(t), { kind: 'mixed', loss: R(200), pending: R(500) });
  // كل الجولات مغلقة بخسارة
  const { s: s2 } = build([{ open: 1000, date: '2026-01-01' }, { round: 0, close: 800, date: '2026-03-01' }]);
  assert.deepEqual(netStatus(compute(s2, TODAY).totals), { kind: 'loss', loss: R(200), pending: 0 });
  // جولة مفتوحة فقط
  const { s: s3 } = build([{ open: 1000, date: '2026-01-01' }]);
  assert.deepEqual(netStatus(compute(s3, TODAY).totals), { kind: 'pending', loss: 0, pending: R(1000) });
  // خسارة في جولة وربح أكبر في أخرى: لا خسارة صافية
  const { s: s4 } = build([
    { open: 1000, date: '2026-01-01' }, { round: 0, close: 800, date: '2026-02-01' },
    { open: 1000, date: '2026-02-02' }, { round: 1, close: 1500, date: '2026-03-01' },
    { open: 2000, date: '2026-03-02' },
  ]);
  assert.equal(netStatus(compute(s4, TODAY).totals).kind, 'pending');
  assert.equal(netStatus(compute(emptyState(), TODAY).totals).kind, 'empty');
  assert.equal(netStatus(compute(build(BASIC).s, TODAY).totals).kind, 'profit');
});

console.log(`\nالنتيجة: ${passed} ناجح، ${failures.length} فاشل`);
if (failures.length) process.exit(1);
