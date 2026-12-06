// التخزين المحلي والنسخ الاحتياطي. لا شيء هنا يغادر الجهاز.
import { emptyState, fullCheck, SCHEMA_VERSION } from './engine.js';

const KEY = 'wahid-investments:data';
const PREV_KEY = 'wahid-investments:previous'; // نسخة سليمة قبل آخر استعادة
const META_KEY = 'wahid-investments:meta';    // تاريخ آخر نسخة احتياطية وعدّاد التغييرات
const PREF_KEY = 'wahid-investments:prefs';

export function storageAvailable(given) {
  try {
    // مجرد الوصول إلى التخزين قد يرمي خطأ في بعض المتصفحات، لذلك داخل try.
    const storage = given || globalThis.localStorage;
    const k = '__wahid_test__';
    storage.setItem(k, '1');
    storage.removeItem(k);
    return true;
  } catch {
    return false;
  }
}

// ترحيل البيانات من إصدارات سابقة (لا يوجد سوى الإصدار 1 حاليًا).
export function migrate(data) {
  if (data && data.version === SCHEMA_VERSION) return data;
  return data; // يرفضه الفحص إن كان إصداره غير معروف
}

export function loadState(storage, today) {
  const raw = storage.getItem(KEY);
  if (!raw) return { state: emptyState(), problems: [] };
  try {
    const data = migrate(JSON.parse(raw));
    const check = fullCheck(data, today);
    return check.ok ? { state: data, problems: [] } : { state: data, problems: check.problems };
  } catch {
    return { state: emptyState(), problems: ['تعذرت قراءة البيانات المحفوظة.'], corrupt: raw };
  }
}

// يحفظ السجل المالي. إذا فشل الحفظ يُرمى خطأ ولا يُعتمد التغيير.
// تحديث عدّاد التذكير خطوة ثانوية: فشلها لا يُلغي حفظ السجل، ويُرجع false فقط.
export function saveState(storage, state) {
  const text = JSON.stringify(state);
  storage.setItem(KEY, text);
  if (storage.getItem(KEY) !== text) throw new Error('save_verify_failed');
  try {
    const meta = loadMeta(storage);
    meta.changesSinceBackup = (meta.changesSinceBackup || 0) + 1;
    storage.setItem(META_KEY, JSON.stringify(meta));
    return true;
  } catch {
    return false;
  }
}

export function loadMeta(storage) {
  try {
    return JSON.parse(storage.getItem(META_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

export function markBackedUp(storage, today) {
  const meta = loadMeta(storage);
  meta.lastBackup = today;
  meta.changesSinceBackup = 0;
  storage.setItem(META_KEY, JSON.stringify(meta));
}

export function loadPrefs(storage) {
  try { return JSON.parse(storage.getItem(PREF_KEY) || '{}') || {}; } catch { return {}; }
}

export function savePrefs(storage, prefs) {
  try { storage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch { /* تفضيلات غير أساسية */ }
}

export function exportPayload(state, today) {
  return JSON.stringify({ app: 'wahid-investments', exportedAt: today, data: state }, null, 2);
}

// يحلل نص النسخة الاحتياطية ويفحصه كاملًا دون أي تعديل على البيانات الحالية.
export function parseBackup(text, today) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, problems: ['الملف ليس نسخة احتياطية صالحة.'] };
  }
  const data = migrate(parsed && parsed.app === 'wahid-investments' ? parsed.data : parsed);
  const check = fullCheck(data, today);
  return check.ok ? { ok: true, data, result: check.result } : { ok: false, problems: check.problems };
}

// استعادة كوحدة واحدة: تُحفظ النسخة الحالية أولًا، ثم تُستبدل البيانات، وعند أي فشل تُعاد كما كانت.
export function restoreBackup(storage, data) {
  const current = storage.getItem(KEY);
  try {
    if (current) storage.setItem(PREV_KEY, current);
    storage.setItem(KEY, JSON.stringify(data));
    return { ok: true };
  } catch (e) {
    try { if (current) storage.setItem(KEY, current); } catch { /* لا شيء آخر ممكن */ }
    return { ok: false, problems: ['تعذر حفظ البيانات المستعادة، وبقيت البيانات السابقة كما هي.'] };
  }
}

export function hasPrevious(storage) {
  return !!storage.getItem(PREV_KEY);
}

export function undoRestore(storage, today) {
  const prev = storage.getItem(PREV_KEY);
  if (!prev) return { ok: false, problems: ['لا توجد نسخة سابقة.'] };
  const check = parseBackup(prev, today);
  if (!check.ok) return check;
  storage.setItem(KEY, prev);
  storage.removeItem(PREV_KEY);
  return { ok: true, data: check.data };
}
