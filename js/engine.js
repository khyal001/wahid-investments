// محرك الحساب: دوال خالصة لا تلمس الواجهة ولا التخزين، وتُختبر وحدها.
// المدخلات المخزنة فقط: الجولات (مع حوالة الإغلاق إن وُجدت) والمبالغ الخارجة.
// كل المؤشرات تُشتق من جديد عند كل استدعاء.

import { addMonths, diffDays, isValidDate, formatDateAr } from './dates.js';
import { expectedProfit } from './money.js';

export const SCHEMA_VERSION = 1;

// حدود آمنة: تمنع أرقامًا تفقد الدقة في الحساب (المبلغ × النسبة يبقى أقل من حد الدقة).
export const MAX_AMOUNT = 10_000_000_000; // 100 مليون ريال بالهللات
export const MAX_RATE = 100_000; // 1000%
export const MAX_ITEMS = 5000;
export const MAX_NAME = 60;
export const MAX_NOTE = 500;

export function emptyState() {
  return { version: SCHEMA_VERSION, seq: 0, rounds: [], outflows: [] };
}

// ترتيب الأحداث في اليوم نفسه: الإغلاق أولًا، ثم المبالغ الخارجة، ثم الافتتاح.
const ORDER = { close: 0, outflow: 1, open: 2 };

function buildEvents(state) {
  const events = [];
  for (const r of state.rounds) {
    events.push({ type: 'open', date: r.payDate, seq: r.seq, round: r });
    if (r.close) events.push({ type: 'close', date: r.close.date, seq: r.seq, round: r });
  }
  for (const o of state.outflows) {
    events.push({ type: 'outflow', date: o.date, seq: o.seq, outflow: o });
  }
  events.sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 :
    ORDER[a.type] - ORDER[b.type] || a.seq - b.seq);
  return events;
}

// الحساب الكامل. today بصيغة YYYY-MM-DD.
export function compute(state, today) {
  const errors = [];
  let balance = 0;
  let personal = 0;
  let out = 0;
  let realized = 0;
  let losses = 0;
  const funding = new Map(); // id -> { fromProfit, fromCapital, fromPocket, fromReturns }
  const timeline = [];

  for (const ev of buildEvents(state)) {
    if (ev.type === 'open') {
      const f = splitFunding(ev.round.amount, balance, personal, out);
      balance -= f.fromReturns;
      personal += f.fromPocket;
      funding.set(ev.round.id, f);
    } else if (ev.type === 'close') {
      const result = ev.round.close.amount - ev.round.amount;
      balance += ev.round.close.amount;
      realized += result;
      if (result < 0) losses += -result;
    } else {
      if (ev.outflow.amount > balance) {
        errors.push({ code: 'outflow_exceeds_balance', id: ev.outflow.id, date: ev.date, balance, amount: ev.outflow.amount });
      }
      balance -= ev.outflow.amount;
      out += ev.outflow.amount;
    }
    const current = currentInvested(state, ev.date);
    const last = timeline[timeline.length - 1];
    const point = { date: ev.date, personal, realized, current };
    if (last && last.date === ev.date) timeline[timeline.length - 1] = point;
    else timeline.push(point);
  }

  const rounds = state.rounds.map((r) => deriveRound(r, funding.get(r.id), today));
  const openRounds = rounds.filter((r) => !r.closed);
  const current = openRounds.reduce((s, r) => s + r.amount, 0);
  const openFromReturns = openRounds.reduce((s, r) => s + r.funding.fromReturns, 0);
  const openFromProfit = openRounds.reduce((s, r) => s + r.funding.fromProfit, 0);
  const openFromCapital = openRounds.reduce((s, r) => s + r.funding.fromCapital, 0);
  const openFromPocket = openRounds.reduce((s, r) => s + r.funding.fromPocket, 0);
  const expectedOpenProfit = openRounds.reduce((s, r) => s + r.expectedProfit, 0);
  const overdueCount = openRounds.filter((r) => r.status === 'overdue').length;

  const exposed = Math.max(0, personal - balance - out);
  const surplus = Math.max(0, balance + out - personal);
  // الربح والخسارة: ما رجع إلى يدك ناقص ما دفعته من جيبك. سالب ما دام رأس المال عند وحيد.
  const net = balance + out - personal;
  // ما في حسابك الشخصي: أرباح (ما زاد عن كل ما دفعته) ثم رأس مال مسترد.
  const profitInHand = Math.min(balance, surplus);
  const capitalInHand = balance - profitInHand;
  // تقسيم اقتصادي لما عند وحيد الآن: ما لم يرجع من رأس مالك، والباقي يعادل أرباحك.
  // لا يدّعي معرفة مصدر كل ريال؛ مصدر تمويل كل جولة في funding.
  const capitalAtWahid = Math.min(current, exposed);
  const profitAtWahid = current - capitalAtWahid;
  const lastRound = rounds.slice().sort((a, b) =>
    (a.payDate < b.payDate ? 1 : a.payDate > b.payDate ? -1 : b.seq - a.seq))[0] || null;
  const balanced = personal + realized === current + balance + out;
  if (!balanced) errors.push({ code: 'unbalanced' });

  return {
    totals: {
      personal, realized, losses, balance, out, current,
      openFromReturns, openFromProfit, openFromCapital, openFromPocket, exposed,
      profitInHand, capitalInHand, allClosed: rounds.length > 0 && openRounds.length === 0, surplus, net, capitalAtWahid, profitAtWahid,
      expectedOpenProfit, overdueCount,
      openCount: openRounds.length, roundCount: rounds.length,
      coverage: personal > 0 ? Math.min(1, (personal - exposed) / personal) : 0,
    },
    rounds,
    lastRound,
    timeline,
    errors,
    ok: errors.length === 0,
  };
}

// تمويل جولة جديدة بالترتيب: من الأرباح أولًا، ثم من رأس المال المسترد، ثم من جيبك.
// الأرباح المتاحة = ما زاد عن كل ما دفعته من جيبك، بحد أقصى ما في حسابك.
export function splitFunding(amount, balance, personal, out) {
  const profitAvail = Math.min(balance, Math.max(0, balance + out - personal));
  const fromProfit = Math.min(amount, profitAvail);
  const fromCapital = Math.min(amount - fromProfit, balance - profitAvail);
  const fromPocket = amount - fromProfit - fromCapital;
  return { fromProfit, fromCapital, fromPocket, fromReturns: fromProfit + fromCapital };
}

// ما في حسابك الشخصي في نهاية تاريخ معين، مقسومًا إلى أرباح ورأس مال مسترد.
export function positionAt(state, date) {
  let balance = 0;
  let personal = 0;
  let out = 0;
  for (const ev of buildEvents(state)) {
    if (ev.date > date) break;
    if (ev.type === 'open') {
      const f = splitFunding(ev.round.amount, balance, personal, out);
      balance -= f.fromReturns;
      personal += f.fromPocket;
    } else if (ev.type === 'close') balance += ev.round.close.amount;
    else { balance -= ev.outflow.amount; out += ev.outflow.amount; }
  }
  const profit = Math.min(balance, Math.max(0, balance + out - personal));
  return { balance, profit, capital: balance - profit };
}

export function balanceAt(state, date) {
  return positionAt(state, date).balance;
}

function currentInvested(state, date) {
  // مجموع مبالغ الجولات المفتوحة في نهاية تاريخ معين (للرسم البياني).
  let sum = 0;
  for (const r of state.rounds) {
    if (r.payDate <= date && !(r.close && r.close.date <= date)) sum += r.amount;
  }
  return sum;
}

function deriveRound(r, funding, today) {
  const exp = expectedProfit(r.amount, r.rate);
  const dueDate = addMonths(r.payDate, r.months);
  const closed = !!r.close;
  const base = {
    ...r,
    funding: funding || { fromProfit: 0, fromCapital: 0, fromReturns: 0, fromPocket: r.amount },
    expectedProfit: exp,
    expectedReturn: r.amount + exp,
    dueDate,
    closed,
  };
  if (closed) {
    const result = r.close.amount - r.amount;
    const lateness = diffDays(dueDate, r.close.date);
    return {
      ...base,
      status: 'closed',
      result,
      diffVsExpected: result - exp,
      actualDays: diffDays(r.payDate, r.close.date),
      overdueDays: Math.max(0, lateness),
      earlyDays: Math.max(0, -lateness),
    };
  }
  const toDue = diffDays(today, dueDate);
  return {
    ...base,
    status: toDue < 0 ? 'overdue' : 'active',
    remainingDays: Math.max(0, toDue),
    overdueDays: Math.max(0, -toDue),
    elapsedDays: Math.max(0, diffDays(r.payDate, today)),
  };
}

// حالة رقم «الربح والخسارة» لجملة البطاقة الرئيسية.
// عند السالب نفصل الخسارة الفعلية (من جولات مغلقة) عن رأس المال الذي لم يرجع بعد.
export function netStatus(t) {
  if (t.roundCount === 0) return { kind: 'empty' };
  if (t.net > 0) return { kind: 'profit' };
  if (t.net === 0) return { kind: 'even' };
  const negative = -t.net;
  if (t.allClosed) return { kind: 'loss', loss: negative, pending: 0 };
  const loss = Math.min(negative, Math.max(0, -t.realized));
  if (loss === 0) return { kind: 'pending', loss: 0, pending: negative };
  return { kind: 'mixed', loss, pending: negative - loss };
}

// ===== التحقق من المدخلات =====

export function validateRoundInput(input, today) {
  const errors = {};
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) errors.amount = 'أدخل مبلغًا أكبر من صفر، بحد أقصى منزلتين عشريتين.';
  else if (input.amount > MAX_AMOUNT) errors.amount = 'المبلغ أكبر من الحد المسموح (100 مليون ريال).';
  if (!Number.isSafeInteger(input.rate) || input.rate < 0) errors.rate = 'أدخل نسبة صفر أو أكبر، بحد أقصى منزلتين عشريتين.';
  else if (input.rate > MAX_RATE) errors.rate = 'النسبة أكبر من الحد المسموح (1000%).';
  if (!Number.isInteger(input.months) || input.months < 1 || input.months > 60) errors.months = 'المدة عدد صحيح من 1 إلى 60 شهرًا.';
  if (!isValidDate(input.payDate)) errors.payDate = 'اختر تاريخ دفع صحيحًا.';
  else if (input.payDate > today) errors.payDate = 'تاريخ الدفع لا يكون بعد اليوم.';
  if (input.name && input.name.length > MAX_NAME) errors.name = 'اسم الباقة لا يتجاوز 60 حرفًا.';
  if (input.note && input.note.length > MAX_NOTE) errors.note = 'الملاحظة لا تتجاوز 500 حرف.';
  return errors;
}

export function validateCloseInput(input, round, today) {
  const errors = {};
  if (!Number.isSafeInteger(input.amount) || input.amount < 0) errors.amount = 'أدخل مبلغ الحوالة، ويُقبل الصفر للخسارة الكاملة.';
  else if (input.amount > MAX_AMOUNT) errors.amount = 'المبلغ أكبر من الحد المسموح (100 مليون ريال).';
  if (!isValidDate(input.date)) errors.date = 'اختر تاريخ تحويل صحيحًا.';
  else if (input.date < round.payDate) errors.date = 'تاريخ التحويل لا يكون قبل تاريخ دفع الجولة.';
  else if (input.date > today) errors.date = 'تاريخ التحويل لا يكون بعد اليوم.';
  return errors;
}

export function validateOutflowInput(input, today) {
  const errors = {};
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0 || input.amount > MAX_AMOUNT) errors.amount = 'أدخل مبلغًا أكبر من صفر وفي حدود 100 مليون ريال.';
  if (!isValidDate(input.date)) errors.date = 'اختر تاريخًا صحيحًا.';
  else if (input.date > today) errors.date = 'التاريخ لا يكون بعد اليوم.';
  return errors;
}

// ===== عمليات تغيير الحالة: ترجع حالة جديدة ولا تعدّل الأصل =====

function nextSeq(state) {
  return state.seq + 1;
}

function newId(prefix, seq) {
  return `${prefix}${seq}-${Math.random().toString(36).slice(2, 8)}`;
}

export function addRound(state, input) {
  const seq = nextSeq(state);
  const round = {
    id: newId('r', seq), seq,
    name: input.name || '', note: input.note || '',
    amount: input.amount, rate: input.rate, payDate: input.payDate, months: input.months,
    close: null,
  };
  return { ...state, seq, rounds: [...state.rounds, round] };
}

export function updateRound(state, id, input) {
  return {
    ...state,
    rounds: state.rounds.map((r) => (r.id === id ? {
      ...r,
      name: input.name || '', note: input.note || '',
      amount: input.amount, rate: input.rate, payDate: input.payDate, months: input.months,
    } : r)),
  };
}

export function closeRound(state, id, close) {
  return {
    ...state,
    rounds: state.rounds.map((r) => (r.id === id ? { ...r, close: { amount: close.amount, date: close.date } } : r)),
  };
}

export function reopenRound(state, id) {
  return { ...state, rounds: state.rounds.map((r) => (r.id === id ? { ...r, close: null } : r)) };
}

export function deleteRound(state, id) {
  return { ...state, rounds: state.rounds.filter((r) => r.id !== id) };
}

export function addOutflow(state, input) {
  const seq = nextSeq(state);
  const outflow = { id: newId('o', seq), seq, amount: input.amount, date: input.date, note: input.note || '' };
  return { ...state, seq, outflows: [...state.outflows, outflow] };
}

export function deleteOutflow(state, id) {
  return { ...state, outflows: state.outflows.filter((o) => o.id !== id) };
}

// يقارن المؤشرات الرئيسية قبل التغيير وبعده لعرض أثره.
const IMPACT_KEYS = [
  ['net', 'الربح والخسارة'],
  ['personal', 'ما دفعته من جيبك'],
  ['current', 'عند وحيد الآن'],
  ['balance', 'في حسابك الشخصي'],
  ['realized', 'أرباح الجولات المغلقة'],
];

export function impactOf(before, after) {
  const changes = [];
  for (const [key, label] of IMPACT_KEYS) {
    if (before.totals[key] !== after.totals[key]) {
      changes.push({ key, label, from: before.totals[key], to: after.totals[key] });
    }
  }
  return changes;
}

// ===== فحص بنية البيانات (للاستعادة والتحميل) =====

export function checkStateShape(data) {
  const problems = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) return ['الملف لا يحتوي بيانات صالحة.'];
  if (data.version !== SCHEMA_VERSION) problems.push(`إصدار البيانات غير مدعوم: ${String(data.version).slice(0, 20)}`);
  if (!Number.isSafeInteger(data.seq) || data.seq < 0) problems.push('رقم التسلسل غير صالح.');
  if (!Array.isArray(data.rounds) || !Array.isArray(data.outflows)) {
    problems.push('قوائم الجولات أو المبالغ الخارجة مفقودة.');
    return problems;
  }
  if (data.rounds.length > MAX_ITEMS || data.outflows.length > MAX_ITEMS) {
    problems.push('عدد العناصر في الملف أكبر من المسموح.');
    return problems;
  }
  const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
  const okText = (x, max) => typeof x === 'string' && x.length <= max;
  const okMoney = (x, min) => Number.isSafeInteger(x) && x >= min && x <= MAX_AMOUNT;
  const ids = new Set();
  const seqs = new Set();
  data.rounds.forEach((r, i) => {
    const n = i + 1;
    // عنصر ليس كائنًا: نسجّل المشكلة ونتوقف عن فحص خصائصه.
    if (!isObj(r)) { problems.push(`الجولة ${n}: بيانات غير صالحة.`); return; }
    if (typeof r.id !== 'string' || r.id.length > 60 || ids.has(r.id)) problems.push(`الجولة ${n}: معرّف مفقود أو مكرر.`);
    else ids.add(r.id);
    if (!Number.isSafeInteger(r.seq) || r.seq < 0 || seqs.has(r.seq)) problems.push(`الجولة ${n}: تسلسل غير صالح.`); else seqs.add(r.seq);
    if (!okMoney(r.amount, 1)) problems.push(`الجولة ${n}: مبلغ غير صالح.`);
    if (!Number.isSafeInteger(r.rate) || r.rate < 0 || r.rate > MAX_RATE) problems.push(`الجولة ${n}: نسبة غير صالحة.`);
    if (!Number.isInteger(r.months) || r.months < 1 || r.months > 60) problems.push(`الجولة ${n}: مدة غير صالحة.`);
    if (!isValidDate(r.payDate)) problems.push(`الجولة ${n}: تاريخ دفع غير صالح.`);
    if (!okText(r.name, MAX_NAME) || !okText(r.note, MAX_NOTE)) problems.push(`الجولة ${n}: نصوص غير صالحة أو طويلة جدًا.`);
    if (r.close !== null) {
      if (!isObj(r.close)) { problems.push(`الجولة ${n}: بيانات الإغلاق غير صالحة.`); return; }
      if (!okMoney(r.close.amount, 0)) problems.push(`الجولة ${n}: مبلغ حوالة غير صالح.`);
      if (!isValidDate(r.close.date)) problems.push(`الجولة ${n}: تاريخ تحويل غير صالح.`);
      else if (isValidDate(r.payDate) && r.close.date < r.payDate) problems.push(`الجولة ${n}: تاريخ التحويل قبل تاريخ الدفع.`);
    }
  });
  data.outflows.forEach((o, i) => {
    const n = i + 1;
    if (!isObj(o)) { problems.push(`المبلغ الخارج ${n}: بيانات غير صالحة.`); return; }
    if (typeof o.id !== 'string' || o.id.length > 60 || ids.has(o.id)) problems.push(`المبلغ الخارج ${n}: معرّف مفقود أو مكرر.`);
    else ids.add(o.id);
    if (!Number.isSafeInteger(o.seq) || o.seq < 0 || seqs.has(o.seq)) problems.push(`المبلغ الخارج ${n}: تسلسل غير صالح.`); else seqs.add(o.seq);
    if (!okMoney(o.amount, 1)) problems.push(`المبلغ الخارج ${n}: مبلغ غير صالح.`);
    if (!isValidDate(o.date)) problems.push(`المبلغ الخارج ${n}: تاريخ غير صالح.`);
    if (!okText(o.note, MAX_NOTE)) problems.push(`المبلغ الخارج ${n}: ملاحظة غير صالحة.`);
  });
  const maxSeq = Math.max(0, ...seqs);
  if (Number.isSafeInteger(data.seq) && data.seq < maxSeq) problems.push('رقم التسلسل أقل من تسلسل العناصر.');
  return problems;
}

// فحص شامل: البنية ثم الحساب (المبالغ الخارجة ومعادلة التوازن).
export function fullCheck(data, today) {
  try {
    return fullCheckUnsafe(data, today);
  } catch {
    // أي خطأ غير متوقع يُعامل كبيانات غير صالحة بدل أن يعطّل الواجهة.
    return { ok: false, problems: ['تعذر فحص البيانات: الملف غير صالح.'] };
  }
}

function fullCheckUnsafe(data, today) {
  const shape = checkStateShape(data);
  if (shape.length) return { ok: false, problems: shape };
  const result = compute(data, today);
  const problems = result.errors.map((e) =>
    e.code === 'outflow_exceeds_balance'
      ? `مبلغ خارج بتاريخ ${formatDateAr(e.date)} أكبر من الرصيد المتاح في ذلك التاريخ.`
      : 'معادلة التوازن غير متحققة.');
  return { ok: problems.length === 0, problems, result };
}
