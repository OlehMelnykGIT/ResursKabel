/**
 * Які позиції прайсу показує сторінка ціни на метал (content/metal_prices.json → tables.match).
 * Прив'язка — за ID, а не за назвою: назви власник вільно міняє в таблиці, ID там незмінні.
 * Без залежностей від Astro: файл імпортують збірка, scripts/sync-prices.ts і тести.
 */
import type { PriceItem } from './prices-schema';

/** Або перелік ID, або вся група прайсу (нові позиції групи з'являються самі). */
export type PriceMatch = { ids: string[] } | { group: string };

/** Видимі позиції: правила — у порядку файла, всередині правила — «порядок» із таблиці. */
export const matchPrices = (items: PriceItem[], match: PriceMatch[]): PriceItem[] =>
  match.flatMap((m) =>
    items
      .filter((i) => i.visible && ('ids' in m ? m.ids.includes(i.id) : i.group === m.group))
      .sort((a, b) => a.sort - b.sort),
  );

/**
 * Нові позиції (ID «p-0001» таблиця ставить сама), яких немає на жодній сторінці металу,
 * хоча їхня група там є. Лише для підказки в лозі збірки.
 */
export const unplacedNew = (items: PriceItem[], match: PriceMatch[]): PriceItem[] => {
  const placed = new Set(matchPrices(items, match).map((i) => i.id));
  const groups = new Set(items.filter((i) => placed.has(i.id)).map((i) => i.group));
  return items.filter((i) => i.visible && /^p-\d+$/.test(i.id) && groups.has(i.group) && !placed.has(i.id));
};
