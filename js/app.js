// ربط الواجهة بالمحرك والتخزين.
import {
  compute, emptyState, addRound, updateRound, closeRound, reopenRound, deleteRound,
  addOutflow, deleteOutflow, validateRoundInput, validateCloseInput, validateOutflowInput,
  fullCheck, impactOf, balanceAt, positionAt,
} from './engine.js';
import {
  storageAvailable, loadState, saveState, loadMeta, markBackedUp, loadPrefs, savePrefs,
  exportPayload, parseBackup, restoreBackup, hasPrevious, undoRestore,
} from './storage.js';
import { parseMoney, parseRate, expectedProfit, formatMoney, moneyToInput, rateToInput } from './money.js';
import { addMonths, diffDays, todayLocal, isValidDate } from './dates.js';
import {
  h, formatDate, money, signedMoney, profitMoney, diffMoney, daysText, renderSummary, renderMore, renderDistribution, renderFilters,
  renderRounds, renderOutflows, roundNumbers, roundTitle, toast, fundingText,
} from './ui.js';

const APP_VERSION = '1.2.2';
const $ = (sel) => document.querySelector(sel);

// ===== الحالة =====
const memoryStore = (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; })();
const canStore = storageAvailable();
const store = canStore ? window.localStorage : memoryStore;
const NO_STORAGE_MSG = 'المتصفح يمنع الحفظ في هذا الجهاز، لذلك أُوقف التسجيل حتى لا تضيع بياناتك. افتح اللوحة من أيقونة الشاشة الرئيسية، أو أوقف وضع التصفح الخاص.';

// يمنع أي تسجيل أو تعديل إذا كان الحفظ الدائم غير متاح.
function requireStorage({ allowLocked = false } = {}) {
  if (!canStore) { toast(NO_STORAGE_MSG); return false; }
  if (locked && !allowLocked) { toast(LOCKED_MSG); return false; }
  return true;
}

let today = todayLocal();
const loaded = loadState(store, today);
let state = loaded.state;
let loadProblems = loaded.problems;
// بيانات محفوظة تالفة: نمنع الحفظ حتى لا تُستبدل، ونحتفظ بنصها الأصلي لنسخه.
let locked = loaded.locked;
const corruptRaw = loaded.raw || '';
const LOCKED_MSG = 'البيانات المحفوظة تالفة، لذلك أُوقف التسجيل حتى لا تُمسح. استعد نسخة احتياطية سليمة، أو انسخ النص الأصلي واحتفظ به.';
let meta = loadMeta(store);
let prefs = loadPrefs(store);
let filter = 'all';
let updateWaiting = null;

applyTheme();

// ===== العرض =====
function render() {
  today = todayLocal();
  meta = loadMeta(store);
  $('#today-label').textContent = formatDate(today);
  $('#app-version').textContent = APP_VERSION;
  const res = compute(state, today);
  renderBanners(res);
  if (locked) {
    // بيانات تالفة: لا نعرض أرقامًا صفرية قد توحي بأنه لا توجد جولات.
    $('#summary').replaceChildren(h('div', { class: 'card', style: 'grid-column:1/-1' },
      h('span', { class: 'card-label' }, 'تعذر عرض المؤشرات'),
      h('span', { class: 'card-note' }, 'البيانات المحفوظة تالفة. استعد نسخة احتياطية سليمة من قسم النسخ الاحتياطي.')));
    $('#more').hidden = true;
    $('#chart').replaceChildren();
    $('#rounds').replaceChildren(h('p', { class: 'empty' }, 'لا يمكن عرض الجولات حتى تُستعاد نسخة سليمة.'));
    $('#outflows-section').hidden = true;
    renderDataPanel();
    return;
  }
  if (res.ok) {
    renderSummary($('#summary'), res);
    renderMore($('#more-body'), res, meta);
    $('#more').hidden = false;
  } else {
    $('#summary').replaceChildren(h('div', { class: 'card', style: 'grid-column:1/-1' },
      h('span', { class: 'card-label' }, 'تعذر عرض المؤشرات'),
      h('span', { class: 'card-note' }, 'توجد مشكلة في البيانات تمنع حسابًا صحيحًا. صدّر نسخة احتياطية الآن، ثم راجع الجولات أو المبالغ الخارجة.')));
    $('#more').hidden = true;
  }
  if (res.ok) renderDistribution($('#chart'), res); else $('#chart').replaceChildren();
  renderFilters($('#filters'), filter, (f) => { filter = f; render(); });
  renderRounds($('#rounds'), res, filter, {
    close: (id) => requireStorage() && openCloseForm(id),
    edit: (id) => requireStorage() && openRoundForm(id),
    remove: (id) => requireStorage() && confirmDeleteRound(id),
  });
  $('#outflows-section').hidden = state.outflows.length === 0;
  renderOutflows($('#outflows'), state, confirmDeleteOutflow);
  renderDataPanel();
}

function isIOS() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function isStandalone() {
  return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
}

function banner(kind, text, actions = []) {
  return h('div', { class: `banner ${kind ? 'banner-' + kind : ''}` },
    h('p', {}, text),
    actions.length ? h('div', { class: 'banner-actions' }, actions) : null);
}

function renderBanners(res) {
  const list = [];
  if (!canStore) list.push(banner('danger', NO_STORAGE_MSG));
  if (locked) {
    list.push(banner('danger', `${LOCKED_MSG} التفاصيل: ${loadProblems.slice(0, 4).join(' ')}`, [
      h('button', { type: 'button', class: 'btn', onclick: copyBackupText }, 'نسخ النص الأصلي'),
    ]));
  } else if (loadProblems.length) list.push(banner('danger', `توجد مشكلة في البيانات المحفوظة: ${loadProblems.join(' ')}`));
  if (!res.ok && !loadProblems.length) list.push(banner('danger', 'اختل توازن الحسابات، لذلك أُخفيت المؤشرات حتى لا تظهر أرقام غير صحيحة.'));
  if (updateWaiting) {
    list.push(banner('', 'نسخة جديدة من اللوحة جاهزة. بياناتك لن تتأثر.', [
      h('button', { type: 'button', class: 'btn', onclick: () => updateWaiting.postMessage('skipWaiting') }, 'تحديث'),
    ]));
  }
  if (isIOS() && !isStandalone() && !prefs.hideInstallHint) {
    list.push(banner('warn', 'للحفاظ على بياناتك: أضف اللوحة إلى الشاشة الرئيسية من زر المشاركة، ثم استخدمها دائمًا من الأيقونة. بيانات سفاري قد تكون منفصلة عن بيانات الأيقونة.', [
      h('button', { type: 'button', class: 'link-btn', onclick: () => { prefs.hideInstallHint = true; savePrefs(store, prefs); render(); } }, 'إخفاء'),
    ]));
  }
  const hasData = state.rounds.length + state.outflows.length > 0;
  const daysSince = meta.lastBackup ? diffDays(meta.lastBackup, today) : null;
  if (hasData && (daysSince === null || daysSince >= 7) && (meta.changesSinceBackup || 0) > 0) {
    list.push(banner('warn', daysSince === null
      ? 'لم تحفظ نسخة احتياطية بعد. بياناتك موجودة في هذا الجهاز فقط.'
      : `مرّ ${daysText(daysSince)} على آخر نسخة احتياطية، وعندك تغييرات لم تُحفظ فيها.`, [
      h('button', { type: 'button', class: 'btn', onclick: exportBackup }, 'حفظ نسخة'),
    ]));
  }
  $('#banners').replaceChildren(...list);
}

// ===== حفظ التغييرات =====
// كل تغيير يمر من هنا: فحص كامل أولًا، ثم الحفظ، ثم العرض.
function commit(next, message) {
  if (!canStore) return [NO_STORAGE_MSG];
  if (locked) return [LOCKED_MSG];
  const check = fullCheck(next, today);
  if (!check.ok) return check.problems;
  try {
    saveState(store, next);
  } catch {
    return ['تعذر الحفظ في الجهاز. لم يُسجَّل التغيير.'];
  }
  state = next;
  loadProblems = [];
  render();
  if (message) toast(message);
  return null;
}

// ===== النافذة السفلية =====
const sheet = $('#sheet');
function openSheet(...children) {
  $('#sheet-body').replaceChildren(...children.filter((c) => c !== null && c !== undefined && c !== false));
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
function closeSheet() {
  if (sheet.open) sheet.close();
}
sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });

function field({ id, label, value = '', type = 'text', inputmode, hint, placeholder, max, multiline }) {
  const input = multiline
    ? h('textarea', { id, name: id, placeholder, maxlength: 500 }, value)
    : h('input', { id, name: id, type, value, inputmode, placeholder, max, autocomplete: 'off', enterkeyhint: 'next' });
  return h('div', { class: 'field', dataset: { field: id } },
    h('label', { for: id }, label), input,
    hint ? h('span', { class: 'hint' }, hint) : null,
    h('span', { class: 'err', hidden: true }));
}

function showFieldErrors(form, errors) {
  form.querySelectorAll('.field').forEach((f) => {
    const msg = errors[f.dataset.field];
    const err = f.querySelector('.err');
    f.classList.toggle('has-error', !!msg);
    err.hidden = !msg;
    err.textContent = msg || '';
  });
  const first = form.querySelector('.has-error input, .has-error textarea');
  if (first) first.focus();
}

function formError(form, problems) {
  form.querySelector('.form-error')?.remove();
  if (!problems || !problems.length) return;
  form.prepend(h('div', { class: 'form-error', role: 'alert' }, problems.join(' ')));
  form.closest('.sheet-inner')?.scrollTo(0, 0);
}

function previewLine(label, valueNode) {
  return h('div', { class: 'line' }, h('span', {}, label), h('span', {}, valueNode));
}

function actionsRow(primaryLabel, extra = [], primaryClass = 'btn') {
  return h('div', { class: 'btn-row' },
    h('button', { type: 'submit', class: primaryClass }, primaryLabel),
    ...extra,
    h('button', { type: 'button', class: 'btn secondary', onclick: closeSheet }, 'إلغاء'));
}

// نافذة تأكيد تعرض أثر التغيير على المؤشرات قبل الحفظ.
function confirmImpact({ title, intro, next, message, danger, confirmLabel = 'تأكيد' }) {
  const before = compute(state, today);
  const check = fullCheck(next, today);
  const body = [h('h3', {}, title)];
  if (intro) body.push(h('p', { class: 'muted' }, intro));
  if (!check.ok) {
    body.push(h('div', { class: 'form-error' }, 'لا يمكن تنفيذ هذا التغيير: ', check.problems.join(' ')),
      h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn secondary', onclick: closeSheet }, 'رجوع')));
    openSheet(...body);
    return;
  }
  const changes = impactOf(before, check.result);
  body.push(changes.length
    ? h('div', { class: 'impact' }, h('p', { class: 'small muted' }, 'أثر التغيير على المؤشرات:'),
      changes.map((c) => h('div', { class: 'line' }, h('span', {}, c.label),
        h('span', {}, 'من ', signedMoney(c.from), ' إلى ', signedMoney(c.to)))))
    : h('p', { class: 'small muted' }, 'لن تتغير المؤشرات الرئيسية.'));
  body.push(h('div', { class: 'btn-row' },
    h('button', { type: 'button', class: danger ? 'btn danger' : 'btn', onclick: () => {
      const problems = commit(next, message);
      if (problems) toast(problems.join(' ')); else closeSheet();
    } }, confirmLabel),
    h('button', { type: 'button', class: 'btn secondary', onclick: closeSheet }, 'رجوع')));
  openSheet(...body);
}

// ===== نموذج الجولة: إضافة وتعديل =====
function openRoundForm(id) {
  const editing = id ? state.rounds.find((r) => r.id === id) : null;
  const form = h('form', { novalidate: true });

  const preview = h('div', { class: 'preview', 'aria-live': 'polite' });
  form.append(
    h('h3', {}, editing ? 'تعديل الجولة' : 'جولة جديدة'),
    field({ id: 'name', label: 'اسم الباقة (اختياري)', value: editing?.name || '', placeholder: 'مثال: باقة العطور' }),
    h('div', { class: 'row-2' },
      field({ id: 'amount', label: 'المبلغ المستثمر (ريال)', value: editing ? moneyToInput(editing.amount) : '', inputmode: 'decimal', placeholder: '0' }),
      field({ id: 'rate', label: 'نسبة الربح المتوقعة %', value: editing ? rateToInput(editing.rate) : '', inputmode: 'decimal', placeholder: '0' })),
    h('div', { class: 'row-2' },
      field({ id: 'payDate', label: 'تاريخ الدفع', type: 'date', value: editing?.payDate || today, max: today }),
      field({ id: 'months', label: 'مدة البيع (أشهر)', value: editing ? String(editing.months) : '', inputmode: 'numeric', placeholder: '6' })),
    field({ id: 'note', label: 'ملاحظة (اختيارية)', value: editing?.note || '', multiline: true }),
    preview,
    actionsRow(editing ? 'حفظ التعديل' : 'حفظ الجولة'));

  const read = () => {
    const v = (n) => form.querySelector(`[name="${n}"]`)?.value ?? '';
    const monthsText = v('months').trim();
    const monthsNum = parseMoney(monthsText);
    return {
      name: v('name').trim(),
      note: v('note').trim(),
      amount: parseMoney(v('amount')),
      rate: parseRate(v('rate')),
      payDate: v('payDate'),
      months: monthsNum !== null && monthsNum % 100 === 0 ? monthsNum / 100 : NaN,
    };
  };

  const buildNext = (input) => {
    if (editing) return updateRound(state, editing.id, input);
    return addRound(state, input);
  };

  function update() {
    const input = read();
    const items = [];
    if (!editing && isValidDate(input.payDate)) {
      const pos = positionAt(state, input.payDate);
      if (pos.balance > 0) {
        items.push(previewLine('أرباح متاحة لإعادة الاستثمار', money(pos.profit)));
        if (pos.capital > 0) items.push(h('div', { class: 'line muted small' }, h('span', {}, 'رأس مالك المسترد في حسابك (ليس من الأرباح)'), h('span', {}, money(pos.capital))));
      }
    }
    if (input.amount && input.rate !== null) {
      const exp = expectedProfit(input.amount, input.rate);
      items.push(previewLine('الربح المتوقع', money(exp)), previewLine('المردود المتوقع', money(input.amount + exp)));
    }
    if (isValidDate(input.payDate) && Number.isInteger(input.months) && input.months >= 1 && input.months <= 60) {
      items.push(previewLine('الاستحقاق التقديري', formatDate(addMonths(input.payDate, input.months))));
    }
    if (input.amount && isValidDate(input.payDate)) {
      const res = compute(buildNext({ ...input, rate: input.rate ?? 0, months: Number.isInteger(input.months) ? input.months : 1 }), today);
      const r = editing ? res.rounds.find((x) => x.id === editing.id) : res.rounds[res.rounds.length - 1];
      if (r) {
        items.push(previewLine('تمويل الجولة', fundingText(r.funding)));
        if (!editing) items.push(previewLine('الربح والخسارة بعد الحفظ', signedMoney(res.totals.net)));
      }
    }
    preview.hidden = items.length === 0;
    preview.replaceChildren(...items);
  }
  form.addEventListener('input', update);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    formError(form, null);
    const input = read();
    const errors = validateRoundInput(input, today);
    showFieldErrors(form, errors);
    if (Object.keys(errors).length) return;
    const next = buildNext(input);
    if (editing) {
      confirmImpact({ title: 'تأكيد تعديل الجولة', next, message: 'حُفظ التعديل' });
      return;
    }
    const problems = commit(next, 'حُفظت الجولة');
    if (problems) formError(form, problems); else closeSheet();
  });

  openSheet(form);
  update();
}

// ===== نموذج الإغلاق =====
function openCloseForm(id) {
  const res = compute(state, today);
  const r = res.rounds.find((x) => x.id === id);
  const numbers = roundNumbers(res.rounds);
  const form = h('form', { novalidate: true });
  const preview = h('div', { class: 'preview', 'aria-live': 'polite' });
  const extra = [];
  if (r.closed) {
    extra.push(h('button', { type: 'button', class: 'btn secondary', onclick: () => confirmImpact({
      title: 'إلغاء إغلاق الجولة',
      intro: 'ستعود الجولة مفتوحة، ويُحذف مبلغ الحوالة من الرصيد.',
      next: reopenRound(state, id), message: 'أُلغي الإغلاق', confirmLabel: 'إلغاء الإغلاق',
    }) }, 'إلغاء الإغلاق'));
  }
  form.append(
    h('h3', {}, `${r.closed ? 'تعديل إغلاق' : 'إغلاق'} ${roundTitle(r, numbers)}`),
    h('p', { class: 'small muted' }, `المبلغ المستثمر ${formatMoney(r.amount)}، والمردود المتوقع ${formatMoney(r.expectedReturn)}.`),
    field({ id: 'amount', label: 'مبلغ الحوالة المستلم (ريال)', value: moneyToInput(r.closed ? r.close.amount : r.expectedReturn), inputmode: 'decimal', hint: 'أدخل صفرًا إذا كانت خسارة كاملة.' }),
    field({ id: 'date', label: 'تاريخ التحويل', type: 'date', value: r.closed ? r.close.date : today, max: today }),
    preview,
    actionsRow(r.closed ? 'حفظ التعديل' : 'إغلاق الجولة', extra));

  const read = () => ({
    amount: parseMoney(form.querySelector('[name="amount"]').value),
    date: form.querySelector('[name="date"]').value,
  });
  function update() {
    const input = read();
    const items = [];
    if (input.amount !== null) {
      const result = input.amount - r.amount;
      items.push(previewLine('الربح الفعلي', profitMoney(result)));
      items.push(previewLine('الفرق عن المتوقع', diffMoney(result - r.expectedProfit)));
    }
    if (isValidDate(input.date) && input.date >= r.payDate) {
      const late = diffDays(r.dueDate, input.date);
      items.push(previewLine('مقارنة بالتقدير', late > 0 ? `تجاوز ${daysText(late)}` : late < 0 ? `أبكر بـ ${daysText(-late)}` : 'في موعده'));
    }
    preview.hidden = items.length === 0;
    preview.replaceChildren(...items);
  }
  form.addEventListener('input', update);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    formError(form, null);
    const input = read();
    const errors = validateCloseInput(input, r, today);
    showFieldErrors(form, errors);
    if (Object.keys(errors).length) return;
    const next = closeRound(state, id, input);
    if (r.closed) {
      confirmImpact({ title: 'تأكيد تعديل الإغلاق', next, message: 'حُفظ التعديل' });
      return;
    }
    const problems = commit(next, 'أُغلقت الجولة');
    if (problems) { formError(form, problems); return; }
    openSheet(
      h('h3', {}, 'أُغلقت الجولة'),
      h('p', {}, `دخل ${formatMoney(input.amount)} إلى حسابك الشخصي.`),
      h('div', { class: 'btn-row' },
        h('button', { type: 'button', class: 'btn', onclick: () => openRoundForm() }, 'افتح جولة جديدة'),
        h('button', { type: 'button', class: 'btn secondary', onclick: closeSheet }, 'تم')));
  });
  openSheet(form);
  update();
}

// ===== الحذف =====
function confirmDeleteRound(id) {
  const res = compute(state, today);
  const r = res.rounds.find((x) => x.id === id);
  confirmImpact({
    title: `حذف ${roundTitle(r, roundNumbers(res.rounds))}`,
    intro: 'سيُحذف كل ما يخص هذه الجولة، وتُعاد حسابات الجولات اللاحقة. لا يمكن التراجع إلا من نسخة احتياطية.',
    next: deleteRound(state, id), message: 'حُذفت الجولة', danger: true, confirmLabel: 'حذف نهائي',
  });
}

function confirmDeleteOutflow(id) {
  const o = state.outflows.find((x) => x.id === id);
  confirmImpact({
    title: 'حذف مبلغ خارج',
    intro: `سيعود ${formatMoney(o.amount)} بتاريخ ${formatDate(o.date)} إلى الرصيد المحسوب.`,
    next: deleteOutflow(state, id), message: 'حُذف المبلغ', danger: true, confirmLabel: 'حذف',
  });
}

// ===== تسجيل مبلغ خرج =====
function openOutflowForm() {
  const form = h('form', { novalidate: true });
  const preview = h('div', { class: 'preview' });
  form.append(
    h('h3', {}, 'تسجيل مبلغ خرج من الاستثمار'),
    h('p', { class: 'small muted' }, 'استخدمه عندما تنفق أو تسحب جزءًا من الرصيد المتاح، حتى لا تفترض اللوحة وجود مال لم يعد موجودًا.'),
    field({ id: 'amount', label: 'المبلغ (ريال)', inputmode: 'decimal', placeholder: '0' }),
    field({ id: 'date', label: 'التاريخ', type: 'date', value: today, max: today }),
    field({ id: 'note', label: 'ملاحظة (اختيارية)', placeholder: 'مثال: مصاريف شخصية' }),
    preview,
    actionsRow('تسجيل'));
  const read = () => ({
    amount: parseMoney(form.querySelector('[name="amount"]').value),
    date: form.querySelector('[name="date"]').value,
    note: form.querySelector('[name="note"]').value.trim(),
  });
  function update() {
    const { date } = read();
    preview.replaceChildren(isValidDate(date) ? previewLine('الرصيد المتاح في هذا التاريخ', money(balanceAt(state, date))) : '');
  }
  form.addEventListener('input', update);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    formError(form, null);
    const input = read();
    const errors = validateOutflowInput(input, today);
    if (!errors.amount && !errors.date) {
      const avail = balanceAt(state, input.date);
      if (input.amount > avail) errors.amount = `المبلغ أكبر من الرصيد المتاح في هذا التاريخ (${formatMoney(avail)}).`;
    }
    showFieldErrors(form, errors);
    if (Object.keys(errors).length) return;
    const problems = commit(addOutflow(state, input), 'سُجِّل المبلغ');
    if (problems) formError(form, problems); else closeSheet();
  });
  openSheet(form);
  update();
}

// ===== النسخ الاحتياطي =====
function backupFileName() {
  return `wahid-investments-${today}.json`;
}

// عند تلف البيانات يُصدَّر النص الأصلي كما هو، ولا يُعدّ ذلك نسخة احتياطية سليمة.
function backupText() {
  return locked ? corruptRaw : exportPayload(state, today);
}
function noteBackedUp() {
  if (locked) return;
  try { markBackedUp(store, today); } catch { /* التذكير غير أساسي */ }
}

// تنزيل الملف مباشرة (يعمل حين لا تتوفر المشاركة أو تفشل).
function downloadFile(file) {
  const url = URL.createObjectURL(file);
  const a = h('a', { href: url, download: file.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// حفظ النسخة الاحتياطية:
// 1) مشاركة ملف JSON كما هو (الطريق المعتاد في الآيفون، ولم يتغير).
// 2) إن رفض المتصفح نوع JSON (بعض متصفحات أندرويد) نشارك الملف نفسه كنص .txt.
// 3) إن تعذرت المشاركة أو فشلت لأي سبب غير إلغائك لها، يُنزَّل الملف مباشرة.
let shareError = null;
async function exportBackup() {
  shareError = null;
  const text = backupText();
  const base = backupFileName().replace(/\.json$/, '');
  const jsonFile = new File([text], `${base}.json`, { type: 'application/json' });
  const txtFile = new File([text], `${base}.txt`, { type: 'text/plain' });
  const canShareFile = (f) => {
    try { return !!(navigator.canShare && navigator.canShare({ files: [f] })); } catch { return false; }
  };
  const shareFile = canShareFile(jsonFile) ? jsonFile : canShareFile(txtFile) ? txtFile : null;
  let msg;
  if (shareFile) {
    try {
      await navigator.share({ files: [shareFile], title: 'نسخة احتياطية: استثماراتي مع وحيد' });
      msg = 'أُرسلت النسخة. تأكد أنك حفظتها في تطبيق الملفات أو مكان آمن.';
    } catch (e) {
      if (e && e.name === 'AbortError') return; // ألغيت المشاركة بنفسك
      shareError = e && e.name ? e.name : 'unknown';
    }
  }
  if (!msg) {
    try {
      downloadFile(jsonFile);
      msg = 'بدأ تنزيل النسخة. تأكد أنها وصلت إلى مجلد التنزيلات.';
    } catch (e) {
      const name = (e && e.name) || shareError || 'unknown';
      toast(`تعذر حفظ الملف (${name}). استخدم «نسخ البيانات نصًا» بدلًا منه.`);
      return;
    }
  }
  noteBackedUp();
  render();
  toast(msg);
}

async function copyBackupText() {
  const text = backupText();
  try {
    await navigator.clipboard.writeText(text);
    noteBackedUp();
    render();
    toast('نُسخت البيانات. الصقها في الملاحظات أو أي مكان آمن.');
  } catch {
    openSheet(
      h('h3', {}, 'انسخ النص يدويًا'),
      h('p', { class: 'small muted' }, 'حدد النص كاملًا وانسخه، ثم الصقه في مكان آمن.'),
      h('div', { class: 'field' }, h('textarea', { readonly: true, style: 'min-height:200px', onfocus: (e) => e.target.select() }, text)),
      h('div', { class: 'btn-row' },
        h('button', { type: 'button', class: 'btn', onclick: () => { noteBackedUp(); render(); closeSheet(); } }, 'نسختها'),
        h('button', { type: 'button', class: 'btn secondary', onclick: closeSheet }, 'إغلاق')));
  }
}

function previewRestore(text) {
  const parsed = parseBackup(text, today);
  if (!parsed.ok) {
    openSheet(h('h3', {}, 'لا يمكن استعادة هذه النسخة'),
      h('div', { class: 'form-error' }, parsed.problems.slice(0, 6).join(' ')),
      h('p', { class: 'small muted' }, 'لم يتغير شيء في بياناتك الحالية.'),
      h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn secondary', onclick: closeSheet }, 'إغلاق')));
    return;
  }
  const t = parsed.result.totals;
  openSheet(
    h('h3', {}, 'معاينة النسخة الاحتياطية'),
    h('div', { class: 'preview' },
      previewLine('عدد الجولات', String(t.roundCount)),
      previewLine('الربح والخسارة', signedMoney(t.net)),
      previewLine('ما دفعته من جيبك', money(t.personal)),
      previewLine('عند وحيد الآن', money(t.current)),
      previewLine('في حسابك الشخصي', money(t.balance))),
    h('p', { class: 'small muted' }, 'ستحل هذه النسخة محل بياناتك الحالية. تُحفظ نسختك الحالية تلقائيًا، ويمكنك التراجع مرة واحدة.'),
    h('div', { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn', onclick: () => {
        if (!requireStorage({ allowLocked: true })) return;
        const res = restoreBackup(store, parsed.data);
        if (!res.ok) { toast(res.problems.join(' ')); return; }
        state = parsed.data; loadProblems = []; locked = false;
        try { markBackedUp(store, today); } catch { /* التذكير غير أساسي */ }
        closeSheet(); render(); toast('استُعيدت البيانات');
      } }, 'استعادة'),
      h('button', { type: 'button', class: 'btn secondary', onclick: closeSheet }, 'إلغاء')));
}

function openPasteRestore() {
  const area = h('textarea', { style: 'min-height:180px', placeholder: 'الصق نص النسخة الاحتياطية هنا' });
  openSheet(
    h('h3', {}, 'استعادة من نص'),
    h('div', { class: 'field' }, area),
    h('div', { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn', onclick: () => previewRestore(area.value) }, 'معاينة'),
      h('button', { type: 'button', class: 'btn secondary', onclick: closeSheet }, 'إلغاء')));
}

function renderDataPanel() {
  const fileInput = h('input', { type: 'file', accept: '.json,application/json,.txt,text/plain', hidden: true });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files[0];
    if (f) previewRestore(await f.text());
  });
  const daysSince = meta.lastBackup ? diffDays(meta.lastBackup, today) : null;
  const status = meta.lastBackup
    ? `آخر نسخة: ${formatDate(meta.lastBackup)} (${daysSince === 0 ? 'اليوم' : `قبل ${daysText(daysSince)}`}).${meta.changesSinceBackup ? ` بعدها ${meta.changesSinceBackup} ${meta.changesSinceBackup === 1 ? 'تغيير' : 'تغييرات'} لم تُحفظ.` : ''}`
    : 'لم تحفظ أي نسخة احتياطية بعد.';
  $('#data-panel').replaceChildren(
    h('p', { class: 'small' }, status),
    h('div', { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn', onclick: exportBackup }, 'حفظ نسخة في ملف'),
      h('button', { type: 'button', class: 'btn secondary', onclick: copyBackupText }, 'نسخ البيانات نصًا')),
    h('div', { class: 'btn-row', style: 'margin-top:8px' },
      h('button', { type: 'button', class: 'btn secondary', onclick: () => fileInput.click() }, 'استعادة من ملف'),
      h('button', { type: 'button', class: 'btn secondary', onclick: openPasteRestore }, 'استعادة من نص')),
    ...(hasPrevious(store) ? [h('button', { type: 'button', class: 'link-btn', style: 'margin-top:8px', onclick: () => confirmUndoRestore() }, 'التراجع عن آخر استعادة')] : []),
    fileInput);
}

function confirmUndoRestore() {
  openSheet(h('h3', {}, 'التراجع عن آخر استعادة'),
    h('p', { class: 'muted' }, 'ستعود البيانات كما كانت قبل آخر استعادة.'),
    h('div', { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn', onclick: () => {
        const res = undoRestore(store, today);
        if (!res.ok) { toast(res.problems.join(' ')); return; }
        state = res.data; loadProblems = []; locked = false; closeSheet(); render(); toast('تم التراجع');
      } }, 'تراجع'),
      h('button', { type: 'button', class: 'btn secondary', onclick: closeSheet }, 'إلغاء')));
}

// ===== المظهر =====
function applyTheme() {
  const t = prefs.theme;
  if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
}
$('#theme-btn').addEventListener('click', () => {
  const order = [undefined, 'dark', 'light'];
  prefs.theme = order[(order.indexOf(prefs.theme) + 1) % order.length];
  savePrefs(store, prefs);
  applyTheme();
  toast(prefs.theme === 'dark' ? 'المظهر الداكن' : prefs.theme === 'light' ? 'المظهر الفاتح' : 'المظهر حسب الجهاز');
});

$('#new-round-btn').addEventListener('click', () => requireStorage() && openRoundForm());

// تحديث الأيام عند العودة إلى التطبيق في يوم جديد.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && todayLocal() !== today) render();
});

// ===== التشغيل دون إنترنت =====
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const watch = (worker) => {
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          updateWaiting = worker;
          render();
        }
      });
    };
    if (reg.waiting && navigator.serviceWorker.controller) { updateWaiting = reg.waiting; render(); }
    reg.addEventListener('updatefound', () => reg.installing && watch(reg.installing));
    // التحقق من وجود تحديث كلما عاد المستخدم إلى اللوحة.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch(() => { /* اللوحة تعمل دون التخزين المؤقت */ });
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded) return;
    reloaded = true;
    location.reload();
  });
}

if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().catch(() => {});
}

render();
// نجح التشغيل: نزيل رسالة التحميل.
document.getElementById('boot')?.remove();
window.__wahidBooted = true;
