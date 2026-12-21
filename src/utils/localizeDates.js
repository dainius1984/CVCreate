export const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MONTHS_PL = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień'];

// Translate month names and "Present"/"obecnie" in a date range string to the given language.
export const localizeDates = (datesStr, language) => {
  if (!datesStr) return datesStr;
  const toPl = language === 'pl';
  const from = toPl ? MONTHS_EN : MONTHS_PL;
  const to = toPl ? MONTHS_PL : MONTHS_EN;
  let out = String(datesStr);
  from.forEach((month, idx) => {
    // \b doesn't work with Polish diacritics, so match on non-letter boundaries
    const re = new RegExp(`(^|[^\\p{L}])${month}(?=$|[^\\p{L}])`, 'giu');
    out = out.replace(re, `$1${to[idx]}`);
  });
  out = toPl ? out.replace(/present/gi, 'obecnie') : out.replace(/obecnie/gi, 'Present');
  return out;
};
