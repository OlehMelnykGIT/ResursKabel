/**
 * Прайс для збірки: content/prices.json (його оновлює scripts/sync-prices.ts з Google Таблиці).
 * Позиції з «показувати = ні» і з невідомою групою на сайт не потрапляють.
 */
import raw from '../../content/prices.json';
import { pricesSchema, isStale, type PriceItem } from './prices-schema';

const parsed = pricesSchema.safeParse(raw);
if (!parsed.success) {
  throw new Error(
    'content/prices.json не відповідає формату:\n' +
      parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n'),
  );
}
const data = parsed.data;

const byOrder = (a: PriceItem, b: PriceItem) => a.sort - b.sort;
const visible = data.items.filter((i) => i.visible);

/** Дата оновлення цін, «РРРР-ММ-ДД». */
export const pricesUpdatedAt = data.updatedAt;

/** Повний час оновлення (ISO), якщо прайс прийшов із таблиці; інакше — порожньо. */
export const pricesUpdatedAtIso = data.updatedAtIso ?? '';

/** Чи старі ціни на момент збірки (у браузері перевіряється ще раз). */
export const pricesStaleAtBuild = isStale(data.updatedAt);

/** Позиції групи (slug послуги) у порядку «порядок». */
export const pricesFor = (group: string): PriceItem[] =>
  visible.filter((i) => i.group === group).sort(byOrder);

/** Позиції для сторінки металу: група + назва (content/metal_prices.json → tables.match). */
export const pricesMatching = (match: { group: string; name: string }[]): PriceItem[] =>
  match.flatMap((m) => {
    const re = new RegExp(m.name, 'iu');
    return pricesFor(m.group).filter((i) => re.test(i.name.uk));
  });

/** Позиції з «на_головну = так», у порядку таблиці (перші три — у першому екрані). */
export const homePrices = (): PriceItem[] => visible.filter((i) => i.home);

/**
 * Позиція для картки послуги: «на_картці = так» (головна позиція групи), інакше перша за порядком.
 * Не мінімум групи: мінімум — найдешевша позиція (ротор, брухт) і відлякує.
 */
export const cardPrice = (group: string): PriceItem | undefined => {
  const rows = pricesFor(group);
  return rows.find((i) => i.card) ?? rows[0];
};
