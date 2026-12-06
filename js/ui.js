// أدوات العرض. كل النصوص تُكتب عبر textContent، فلا تُفسَّر أي ملاحظة كشيفرة.
import { formatMoney, formatRate } from './money.js';
import { formatDateAr } from './dates.js';
import { netStatus } from './engine.js';

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function formatDate(str) {
  return str ? formatDateAr(str) : '';
}

// المبلغ السالب يُكتب بكلمة بدل الإشارة، لأن الإشارة تلتبس في النص العربي.
export function money(v, cls, negWord = 'سالب') {
  const abs = formatMoney(Math.abs(v), { withUnit: false });
  return h('span', { class: ['num', cls].filter(Boolean).join(' ') },
    v < 0 ? `${negWord} ` : '', h('bdi', { dir: 'ltr' }, abs), ' ريال');
}

// للربح: الموجب ربح والسالب خسارة.
export function profitMoney(v) {
  return money(v, signedClass(v), 'خسارة');
}

// للفرق عن المتوقع.
export function diffMoney(v) {
  if (v === 0) return h('span', {}, 'مطابق للمتوقع');
  const abs = formatMoney(Math.abs(v), { withUnit: false });
  return h('span', { class: `num ${signedClass(v)}` }, v > 0 ? 'أعلى بـ ' : 'أقل بـ ', h('bdi', { dir: 'ltr' }, abs), ' ريال');
}

export function roundsCountText(n) {
  if (n === 1) return 'جولة واحدة';
  if (n === 2) return 'جولتان';
  if (n >= 3 && n <= 10) return `${n} جولات`;
  return `${n} جولة`;
}

function signedClass(v) {
  return v > 0 ? 'pos' : v < 0 ? 'neg' : '';
}

export function daysText(n) {
  if (n === 0) return 'صفر أيام';
  if (n === 1) return 'يوم واحد';
  if (n === 2) return 'يومان';
  if (n >= 3 && n <= 10) return `${n} أيام`;
  return `${n} يومًا`;
}

export function monthsText(n) {
  if (n === 1) return 'شهر واحد';
  if (n === 2) return 'شهران';
  if (n >= 3 && n <= 10) return `${n} أشهر`;
  return `${n} شهرًا`;
}

// ===== الملخص =====

// مبلغ بإشارة صريحة (سالب أو موجب)، معزول الاتجاه حتى لا تنقلب الإشارة.
export function signedMoney(v) {
  const sign = v < 0 ? '−' : v > 0 ? '+' : '';
  return h('span', { class: `num ${signedClass(v)}` },
    h('bdi', { dir: 'ltr' }, sign + formatMoney(Math.abs(v), { withUnit: false })), ' ريال');
}

export function renderSummary(container, res) {
  const t = res.totals;
  const pct = Math.round(t.coverage * 100);
  const st = netStatus(t);
  const caption = {
    empty: 'سجّل أول جولة لتبدأ المتابعة.',
    profit: 'استرددت رأس مالك كاملًا، وهذا ربحك الصافي.',
    even: 'استرددت رأس مالك بالضبط، ولا ربح بعد.',
    loss: 'خسارة فعلية: أُغلقت الجولات ولم يرجع هذا المبلغ.',
    pending: 'ليست خسارة، بل جزء من رأس مالك لم يرجع إليك بعد.',
    mixed: `منها خسارة فعلية ${formatMoney(st.loss)} من جولات مغلقة، و${formatMoney(st.pending)} من رأس مالك لم يرجع بعد.`,
  }[st.kind];

  container.replaceChildren(
    h('div', { class: 'card hero' },
      h('span', { class: 'card-label' }, 'الربح والخسارة (ريال)'),
      h('span', { class: `card-value ${signedClass(t.net)}` },
        h('bdi', { dir: 'ltr' }, (t.net < 0 ? '−' : t.net > 0 ? '+' : '') + formatMoney(Math.abs(t.net), { withUnit: false }))),
      h('span', { class: 'card-note' }, caption),
      t.personal > 0 ? h('div', { class: 'progress', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'نسبة استرداد رأس المال' },
        h('span', { style: `width:${pct}%` })) : null,
      t.personal > 0 ? h('span', { class: 'card-note' }, `استرددت ${pct}% من ${formatMoney(t.personal)} دفعتها من جيبك.`) : null),
    h('div', { class: 'card' },
      h('span', { class: 'card-label' }, 'عند وحيد الآن'),
      h('span', { class: 'card-value' }, money(t.current)),
      h('span', { class: 'card-note' }, t.current > 0
        ? (t.profitAtWahid === 0
          ? 'كلها من رأس مالك الذي لم يرجع بعد.'
          : t.capitalAtWahid === 0
            ? 'رأس مالك رجع إليك، وهذا المبلغ يعادل أرباحك.'
            : `منها ${formatMoney(t.capitalAtWahid)} من رأس مالك لم يرجع بعد، و${formatMoney(t.profitAtWahid)} تعادل أرباحك.`)
        : 'لا توجد جولات مفتوحة.'),
      t.current > 0 ? h('span', { class: 'card-note risk' }, 'معرّضة للخطر حتى تعود إليك') : null),
    h('div', { class: 'card' },
      h('span', { class: 'card-label' }, 'في حسابك الشخصي'),
      h('span', { class: 'card-value' }, money(t.balance)),
      h('span', { class: 'card-note' }, t.balance > 0
        ? `حوالات وصلتك ولم تدخلها في جولة، منها أرباح ${formatMoney(t.profitInHand)}، ورأس مال مسترد ${formatMoney(t.capitalInHand)}. اللوحة لا تعرف ما صرفته منها.`
        : 'حوالات وصلتك ولم تدخلها في جولة.')),
  );
}

export function renderMore(container, res, meta) {
  const t = res.totals;
  const item = (label, explain, valueNode) =>
    h('div', { class: 'metric' },
      h('div', { class: 'metric-text' }, h('span', {}, label), h('span', { class: 'small muted' }, explain)),
      h('span', { class: 'metric-value' }, valueNode));
  container.replaceChildren(...[
    item('أرباح الجولات المغلقة', t.realized > 0
      ? 'مجموع أرباح الجولات المغلقة، بعد طرح خسائرها.'
      : 'مجموع نتائج الجولات المغلقة.', profitMoney(t.realized)),
    item('ما دفعته من جيبك', 'كل ما دفعته من مالك الخاص منذ البداية.', money(t.personal)),
    item(h('span', {}, 'الربح المتوقع للجولات المفتوحة', h('span', { class: 'tag-expected' }, 'متوقع')), 'تقدير فقط، ولا يدخل في أي رقم آخر.', money(t.expectedOpenProfit)),
    item('الخسائر المتراكمة', 'مجموع خسائر الجولات المغلقة.', money(t.losses, t.losses > 0 ? 'neg' : '')),
    item('جولات تجاوزت المدة المتوقعة', 'من الجولات المفتوحة حاليًا.', h('span', { class: 'num' }, String(t.overdueCount))),
    t.out > 0 ? item('مجموع ما خرج من الاستثمار', 'مبالغ مسجلة في إصدار سابق.', money(t.out)) : null,
    item('آخر نسخة احتياطية', 'تحفظ بياناتك من الضياع.', meta.lastBackup ? formatDate(meta.lastBackup) : 'لم تُنشأ بعد'),
  ].filter(Boolean));
}

// ===== توزيع الأموال =====

function pctText(v, total) {
  if (total <= 0) return '0%';
  const p = (v / total) * 100;
  return `${p < 10 && p > 0 ? p.toFixed(1) : Math.round(p)}%`;
}

function stackedBar(title, segs) {
  const total = segs.reduce((s, x) => s + Math.max(0, x.value), 0);
  if (total <= 0) return null;
  return h('div', { class: 'dist' },
    title ? h('div', { class: 'dist-title' }, title) : null,
    h('div', { class: 'dist-bar', role: 'img', 'aria-label': segs.map((x) => `${x.label} ${pctText(x.value, total)}`).join('، ') },
      segs.filter((x) => x.value > 0).map((x) =>
        h('span', { class: `seg ${x.cls}`, style: `flex-grow:${x.value}`, title: `${x.label}: ${formatMoney(x.value)}` }))),
    h('div', { class: 'dist-rows' },
      segs.map((x) => h('div', { class: 'dist-row' },
        h('span', {}, h('i', { class: `sw ${x.cls}` }), x.label),
        h('span', { class: 'dist-val' }, money(x.value), h('span', { class: 'muted' }, ` (${pctText(x.value, total)})`))))));
}

export function renderDistribution(container, res) {
  const t = res.totals;
  if (t.roundCount === 0) {
    container.replaceChildren(h('p', { class: 'empty' }, 'سيظهر التوزيع بعد تسجيل أول جولة.'));
    return;
  }
  const parts = [];
  // لكل معنى لون ثابت: بنفسجي لرأس المال، وكهرماني للأرباح، وأزرق لما عند وحيد،
  // وأخضر لما في حسابك الشخصي، ووردي لما دفعته من جيبك في الجولة.
  parts.push(t.realized >= 0
    ? stackedBar('', [
      { label: 'رأس مالك', value: t.personal, cls: 's1' },
      { label: 'أرباح الجولات المغلقة', value: t.realized, cls: 's2' }])
    : stackedBar('', [
      { label: 'الباقي من رأس مالك', value: t.personal + t.realized, cls: 's1' },
      { label: 'خسائر', value: -t.realized, cls: 'sloss' }]));
  parts.push(stackedBar('أين أموالك الآن', [
    { label: 'عند وحيد', value: t.current, cls: 's4' },
    { label: 'في حسابك الشخصي', value: t.balance, cls: 's3' }]));
  const lr = res.lastRound;
  if (lr) {
    const numbers = roundNumbers(res.rounds);
    parts.push(stackedBar(`تمويل آخر جولة: ${roundTitle(lr, numbers)}`, [
      { label: 'من الأرباح', value: lr.funding.fromProfit, cls: 's2' },
      { label: 'من رأس مالك المسترد', value: lr.funding.fromCapital, cls: 's1' },
      { label: 'من جيبك', value: lr.funding.fromPocket, cls: 's5' }]));
  }
  container.replaceChildren(...parts.filter(Boolean));
}

// ===== الجولات =====

export const FILTERS = [
  ['all', 'الكل'],
  ['open', 'المفتوحة'],
  ['overdue', 'المتجاوزة'],
  ['closed', 'المغلقة'],
];

export function renderFilters(container, current, onChange) {
  container.replaceChildren(...FILTERS.map(([key, label]) =>
    h('button', { type: 'button', class: 'chip', 'aria-pressed': String(current === key), onclick: () => onChange(key) }, label)));
}

export function roundNumbers(rounds) {
  const sorted = rounds.slice().sort((a, b) => (a.payDate < b.payDate ? -1 : a.payDate > b.payDate ? 1 : a.seq - b.seq));
  return new Map(sorted.map((r, i) => [r.id, i + 1]));
}

export function roundTitle(r, numbers) {
  return r.name ? r.name : `الجولة ${numbers.get(r.id)}`;
}

export function renderRounds(container, res, filter, actions) {
  const numbers = roundNumbers(res.rounds);
  let list = res.rounds.slice();
  if (filter === 'open') list = list.filter((r) => !r.closed);
  if (filter === 'overdue') list = list.filter((r) => r.status === 'overdue');
  if (filter === 'closed') list = list.filter((r) => r.closed);
  list.sort((a, b) => {
    if (a.closed !== b.closed) return a.closed ? 1 : -1;
    if (!a.closed) return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0;
    return a.close.date > b.close.date ? -1 : a.close.date < b.close.date ? 1 : 0;
  });
  if (list.length === 0) {
    container.replaceChildren(h('p', { class: 'empty' },
      res.rounds.length === 0 ? 'لا توجد جولات بعد. اضغط «جولة جديدة» لتسجيل أول جولة.' : 'لا توجد جولات في هذا التصنيف.'));
    return;
  }
  container.replaceChildren(...list.map((r) => roundCard(r, numbers, actions)));
}

function kv(k, v) {
  return h('div', {}, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v));
}

// وصف مصدر تمويل الجولة: من الأرباح، ومن رأس المال المسترد، ومن جيبك.
export function fundingText(f) {
  const parts = [
    [f.fromProfit, 'من الأرباح'],
    [f.fromCapital, 'من رأس مالك المسترد'],
    [f.fromPocket, 'من جيبك'],
  ].filter(([v]) => v > 0);
  if (parts.length === 0) return '—';
  if (parts.length === 1) return `${parts[0][1]} بالكامل`;
  return parts.map(([v, label]) => `${formatMoney(v)} ${label}`).join('، و');
}

function roundCard(r, numbers, actions) {
  let badge;
  if (r.closed) badge = r.result < 0 ? h('span', { class: 'badge loss' }, 'مغلقة بخسارة') : h('span', { class: 'badge closed' }, 'مغلقة');
  else if (r.status === 'overdue') badge = h('span', { class: 'badge overdue' }, `تجاوزت المدة بـ ${daysText(r.overdueDays)}`);
  else badge = h('span', { class: 'badge active' }, `باقٍ ${daysText(r.remainingDays)}`);

  const grid = h('div', { class: 'round-grid' },
    kv('المبلغ المستثمر', money(r.amount)),
    kv('نسبة الربح المتوقعة', h('span', { class: 'num' }, formatRate(r.rate))),
    kv('تاريخ الدفع', formatDate(r.payDate)),
    kv('الاستحقاق التقديري', `${formatDate(r.dueDate)} (${monthsText(r.months)})`),
  );
  if (r.closed) {
    grid.append(
      kv('مبلغ الحوالة', money(r.close.amount)),
      kv('تاريخ التحويل', formatDate(r.close.date)),
      kv('الربح الفعلي', profitMoney(r.result)),
      kv('الفرق عن المتوقع', diffMoney(r.diffVsExpected)),
      kv('المدة الفعلية', daysText(r.actualDays)),
      kv('مقارنة بالتقدير', r.overdueDays > 0 ? `تجاوز ${daysText(r.overdueDays)}` : r.earlyDays > 0 ? `أبكر بـ ${daysText(r.earlyDays)}` : 'في موعده'),
    );
  } else {
    grid.append(
      kv(h('span', {}, 'الربح المتوقع ', h('span', { class: 'tag-expected' }, 'متوقع')), money(r.expectedProfit)),
      kv('المردود المتوقع', money(r.expectedReturn)),
    );
  }
  grid.append(kv('التمويل', fundingText(r.funding)));

  let progress = null;
  if (!r.closed) {
    const total = r.elapsedDays + r.remainingDays;
    const pct = r.status === 'overdue' ? 100 : total > 0 ? Math.round((r.elapsedDays / total) * 100) : 0;
    progress = h('div', { class: 'progress light', 'aria-hidden': 'true' }, h('span', { style: `width:${pct}%` }));
  }

  const act = h('div', { class: 'round-actions' });
  if (!r.closed) act.append(h('button', { type: 'button', class: 'link-btn', onclick: () => actions.close(r.id) }, 'إغلاق الجولة'));
  else act.append(h('button', { type: 'button', class: 'link-btn', onclick: () => actions.close(r.id) }, 'تعديل الإغلاق'));
  act.append(
    h('button', { type: 'button', class: 'link-btn', onclick: () => actions.edit(r.id) }, 'تعديل'),
    h('button', { type: 'button', class: 'link-btn danger', onclick: () => actions.remove(r.id) }, 'حذف'));

  return h('article', { class: 'round' },
    h('div', { class: 'round-head' }, h('span', { class: 'round-title' }, roundTitle(r, numbers)), badge),
    progress,
    grid,
    r.note ? h('p', { class: 'round-note' }, r.note) : null,
    act);
}

// ===== المبالغ الخارجة =====

export function renderOutflows(container, state, onDelete) {
  const list = state.outflows.slice().sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : b.seq - a.seq));
  if (list.length === 0) {
    container.replaceChildren(h('p', { class: 'empty small' }, 'لا توجد مبالغ مسجلة.'));
    return;
  }
  container.replaceChildren(...list.map((o) =>
    h('div', { class: 'out-item' },
      h('div', {}, h('div', {}, money(o.amount)), h('div', { class: 'small muted' }, formatDate(o.date), o.note ? ` — ${o.note}` : '')),
      h('button', { type: 'button', class: 'link-btn danger', onclick: () => onDelete(o.id) }, 'حذف'))));
}

// ===== تنبيه عائم قصير =====

let toastTimer;
export function toast(message) {
  document.querySelector('.toast')?.remove();
  const el = h('div', { class: 'toast', role: 'status' }, message);
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 2800);
}
