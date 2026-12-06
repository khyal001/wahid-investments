// المبالغ تُخزَّن بالهللات أعدادًا صحيحة، والنسب بأجزاء من المئة (100.00% = 10000).

const DIGIT_MAP = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

// يحوّل الأرقام العربية والفواصل إلى صيغة قياسية: «١٬٥٠٠٫٥» تصبح «1500.5».
export function normalizeNumberText(input) {
  if (input === null || input === undefined) return '';
  let s = String(input).trim();
  s = s.replace(/[٠-٩۰-۹]/g, (c) => DIGIT_MAP[c]);
  s = s.replace(/[٬,\s ٬]/g, ''); // فواصل الآلاف والمسافات
  s = s.replace(/[٫]/g, '.'); // الفاصلة العشرية العربية
  return s;
}

// يرجع عددًا صحيحًا بوحدة 1/100، أو null إذا كان الإدخال غير صالح.
function parseHundredths(input) {
  const s = normalizeNumberText(input);
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const value = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return Number.isSafeInteger(value) ? value : null;
}

export function parseMoney(input) {
  return parseHundredths(input);
}

export function parseRate(input) {
  const s = normalizeNumberText(input).replace(/%$/, '');
  return parseHundredths(s);
}

// الربح المتوقع بالهللات مع تقريب نصف الهللة إلى الأعلى.
export function expectedProfit(amountHalalas, rateHundredths) {
  // amount × rate / 10000 ، والقيم موجبة دائمًا.
  return Math.floor((amountHalalas * rateHundredths + 5000) / 10000);
}

export function formatMoney(halalas, { withUnit = true } = {}) {
  const negative = halalas < 0;
  const abs = Math.abs(halalas);
  const riyals = Math.floor(abs / 100);
  const frac = abs % 100;
  let text = riyals.toLocaleString('en-US');
  if (frac !== 0) text += '.' + String(frac).padStart(2, '0');
  if (negative) text = '−' + text;
  return withUnit ? `${text} ريال` : text;
}

export function formatRate(hundredths) {
  const whole = Math.floor(hundredths / 100);
  const frac = hundredths % 100;
  return frac === 0 ? `${whole}%` : `${whole}.${String(frac).padStart(2, '0').replace(/0$/, '')}%`;
}

// يحوّل المبلغ المخزن إلى نص صالح للتعديل في حقل الإدخال.
export function moneyToInput(halalas) {
  const riyals = Math.floor(halalas / 100);
  const frac = halalas % 100;
  return frac === 0 ? String(riyals) : `${riyals}.${String(frac).padStart(2, '0')}`;
}

export function rateToInput(hundredths) {
  const whole = Math.floor(hundredths / 100);
  const frac = hundredths % 100;
  return frac === 0 ? String(whole) : `${whole}.${String(frac).padStart(2, '0')}`;
}
