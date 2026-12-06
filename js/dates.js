// دوال التواريخ: كل التواريخ نصوص بصيغة YYYY-MM-DD ولا تدخل فيها الساعات.
// تُحسب الأيام بالتقويم وحده، فلا تتأثر بالمنطقة الزمنية.

const DAY_MS = 86400000;

export function isValidDate(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= daysInMonth(y, m);
}

export function daysInMonth(year, month) {
  // month من 1 إلى 12
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function toDayNumber(str) {
  const [y, m, d] = str.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

export function fromDayNumber(n) {
  const dt = new Date(n * DAY_MS);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// إضافة أشهر تقويمية، مع التثبيت على آخر يوم في الشهر عند الحاجة.
export function addMonths(str, months) {
  const [y, m, d] = str.split('-').map(Number);
  const total = (m - 1) + months;
  const ny = y + Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12 + 1;
  const nd = Math.min(d, daysInMonth(ny, nm));
  return `${ny}-${String(nm).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
}

// الفرق بالأيام دون احتساب يوم البداية.
export function diffDays(fromStr, toStr) {
  return toDayNumber(toStr) - toDayNumber(fromStr);
}

// تاريخ اليوم حسب تقويم الجهاز المحلي.
export function todayLocal(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

export function formatDateAr(str) {
  if (!isValidDate(str)) return str;
  const [y, m, d] = str.split('-').map(Number);
  return `${d} ${MONTHS_AR[m - 1]} ${y}`;
}
