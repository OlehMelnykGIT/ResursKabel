/** Калькулятор «вага × ціна» (PriceCalc.astro). Чистий модуль — тести: tests/unit/price-calc.test.ts. */
type Lang = 'uk' | 'ru';

/** «1 250,5» → 1250.5; порожнє, нечислове, ≤ 0 або понад 1000 т → null */
export function parseWeight(raw: string): number | null {
  const s = raw.replace(/\s|кг/gi, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 && n <= 1_000_000 ? n : null;
}

const nf = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 });

/** Сума для ціни min–max грн/кг: «8 000–20 000 грн», «46 500 грн», «від 2 000 грн» */
export function calcTotal(kg: number, min: number | undefined, max: number | undefined, lang: Lang): string {
  const sum = (p: number) => nf.format(Math.round(kg * p));
  if (min !== undefined && max !== undefined)
    return min === max ? `${sum(min)} грн` : `${sum(min)}–${sum(max)} грн`;
  if (min !== undefined) return `${lang === 'ru' ? 'от' : 'від'} ${sum(min)} грн`;
  if (max !== undefined) return `до ${sum(max)} грн`;
  return '';
}
