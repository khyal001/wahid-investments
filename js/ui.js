// أدوات العرض. كل النصوص تُكتب عبر textContent، فلا تُفسَّر أي ملاحظة كشيفرة.
import { formatMoney, formatRate } from './money.js';
import { toDayNumber, fromDayNumber, formatDateAr } from './dates.js';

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

export function renderSummary(container, res, actions) {
  const t = res.totals;
  const pct = Math.round(t.coverage * 100);
  container.replaceChildren(
    h('div', { class: 'card hero' },
      h('span', { class: 'card-label' }, 'رأس المال المكشوف'),
      h('span', { class: 'card-value' }, money(t.exposed)),
      h('div', { class: 'progress', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'نسبة تغطية رأس المال' },
        h('span', { style: `width:${pct}%` })),
      h('span', { class: 'card-note' },
        t.personal === 0 ? 'لم تدفع شيئًا من جيبك بعد.'
          : t.exposed === 0 ? `رأس مالك مغطى بالكامل (${formatMoney(t.personal)}).`
            : `مغطى ${pct}% من ${formatMoney(t.personal)} دفعتها من جيبك.`)),
    h('div', { class: 'card' },
      h('span', { class: 'card-label' }, 'صافي الربح المحقق'),
      h('span', { class: 'card-value' }, profitMoney(t.realized)),
      h('span', { class: 'card-note' }, t.losses > 0 ? `منها خسائر ${formatMoney(t.losses)}` : 'من الجولات المغلقة فقط')),
    h('div', { class: 'card' },
      h('span', { class: 'card-label' }, 'الرصيد المتاح'),
      h('span', { class: 'card-value' }, money(t.balance)),
      h('span', { class: 'card-note' }, 'مردود لم يُعَد استثماره'),
      t.balance > 0 ? h('button', { type: 'button', class: 'link-btn', onclick: actions.addOutflow }, 'تسجيل مبلغ خرج') : null),
    h('div', { class: 'card hero-wide', style: 'grid-column: 1 / -1' },
      h('span', { class: 'card-label' }, t.openCount ? `الاستثمار الجاري (${roundsCountText(t.openCount)})` : 'الاستثمار الجاري'),
      h('span', { class: 'card-value' }, money(t.current)),
      t.current > 0
        ? h('span', { class: 'card-note' }, `من مردودات سابقة ${formatMoney(t.openFromReturns)}، ومن جيبك ${formatMoney(t.openFromPocket)}`)
        : h('span', { class: 'card-note' }, 'لا توجد جولات مفتوحة')),
  );
}

export function renderMore(container, res, meta) {
  const t = res.totals;
  const item = (label, explain, valueNode) =>
    h('div', { class: 'metric' },
      h('div', { class: 'metric-text' }, h('span', {}, label), h('span', { class: 'small muted' }, explain)),
      h('span', { class: 'metric-value' }, valueNode));
  container.replaceChildren(
    item('الفائض خارج الاستثمار', 'ما رجع إليك فوق كل ما دفعته من جيبك، سواء بقي في الرصيد أو خرج.', money(t.surplus, t.surplus > 0 ? 'pos' : '')),
    item('مجموع ما خرج من الاستثمار', 'المبالغ التي سجلت أنك أنفقتها أو سحبتها من الرصيد.', money(t.out)),
    item('التمويل الشخصي الإجمالي', 'كل ما دفعته من جيبك منذ البداية.', money(t.personal)),
    item(h('span', {}, 'الربح المتوقع للجولات المفتوحة', h('span', { class: 'tag-expected' }, 'متوقع')), 'تقدير فقط، ولا يدخل في أي رقم محقق.', money(t.expectedOpenProfit)),
    item('الخسائر المتراكمة', 'مجموع خسائر الجولات المغلقة.', money(t.losses, t.losses > 0 ? 'neg' : '')),
    item('جولات تجاوزت المدة المتوقعة', 'من الجولات المفتوحة حاليًا.', h('span', { class: 'num' }, String(t.overdueCount))),
    item('آخر نسخة احتياطية', 'تحفظ بياناتك من الضياع.', meta.lastBackup ? formatDate(meta.lastBackup) : 'لم تُنشأ بعد'),
  );
}

// ===== الرسم البياني =====

export function renderChart(container, res, today) {
  const pts = res.timeline.slice();
  if (pts.length === 0) {
    container.replaceChildren(h('p', { class: 'empty' }, 'سيظهر الرسم بعد تسجيل أول جولة.'));
    return;
  }
  const last = pts[pts.length - 1];
  if (last.date < today) pts.push({ ...last, date: today });
  if (pts.length === 1) pts.push({ ...pts[0], date: fromDayNumber(toDayNumber(pts[0].date) + 1) });

  const W = 640, H = 240, L = 58, R = 12, T = 12, B = 30;
  const x0 = toDayNumber(pts[0].date), x1 = toDayNumber(pts[pts.length - 1].date);
  const series = [
    { key: 'personal', label: 'التمويل الشخصي التراكمي', color: 'var(--purple)' },
    { key: 'realized', label: 'صافي الربح المحقق', color: 'var(--good)' },
    { key: 'current', label: 'الاستثمار الجاري', color: 'var(--muted)', dash: '5 4' },
  ];
  let min = 0, max = 0;
  for (const p of pts) for (const s of series) { min = Math.min(min, p[s.key]); max = Math.max(max, p[s.key]); }
  if (max === min) max = min + 100;
  const nice = niceStep((max - min) / 4);
  min = Math.floor(min / nice) * nice;
  max = Math.ceil(max / nice) * nice;
  const sx = (d) => L + ((toDayNumber(d) - x0) / Math.max(1, x1 - x0)) * (W - L - R);
  const sy = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);

  const svgNS = 'http://www.w3.org/2000/svg';
  const S = (tag, attrs, text) => {
    const el = document.createElementNS(svgNS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const svg = S('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart-svg', role: 'img', 'aria-label': 'تطور التمويل الشخصي والربح المحقق والاستثمار الجاري عبر الزمن', direction: 'ltr' });
  for (let v = min; v <= max + 1; v += nice) {
    svg.append(S('line', { x1: L, x2: W - R, y1: sy(v), y2: sy(v), class: 'grid' }));
    svg.append(S('text', { x: L - 6, y: sy(v) + 4, 'text-anchor': 'end' }, shortMoney(v)));
  }
  svg.append(S('text', { x: L, y: H - 8, 'text-anchor': 'start' }, formatDate(pts[0].date)));
  svg.append(S('text', { x: W - R, y: H - 8, 'text-anchor': 'end' }, formatDate(pts[pts.length - 1].date)));
  for (const s of series) {
    // خط متدرج: القيمة ثابتة حتى الحدث التالي
    let d = '';
    pts.forEach((p, i) => {
      const x = sx(p.date), y = sy(p[s.key]);
      if (i === 0) d += `M${x},${y}`;
      else d += `H${x}V${y}`;
    });
    svg.append(S('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 2.5, 'stroke-dasharray': s.dash || 'none', 'stroke-linejoin': 'round' }));
  }
  const legend = h('div', { class: 'legend' },
    series.map((s) => h('span', {}, h('i', { style: `background:${s.color}` }), s.label)));
  container.replaceChildren(svg, legend);
}

function niceStep(raw) {
  const pow = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1))));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= raw) return m * pow;
  return 10 * pow;
}

function shortMoney(halalas) {
  const v = halalas / 100;
  const abs = Math.abs(v);
  const sign = v < 0 ? '−' : '';
  if (abs >= 1e6) return `${sign}${+(abs / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${sign}${+(abs / 1e3).toFixed(1)}K`;
  return `${sign}${abs}`;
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
  grid.append(kv('التمويل', r.funding.fromReturns === 0
    ? 'من جيبك بالكامل'
    : r.funding.fromPocket === 0
      ? 'من مردودات سابقة بالكامل'
      : `${formatMoney(r.funding.fromReturns)} من المردود، و${formatMoney(r.funding.fromPocket)} من جيبك`));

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
