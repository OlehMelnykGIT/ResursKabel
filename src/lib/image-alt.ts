/**
 * Alt для фото зі старого сайту — з content/image_alts.json: там описано, що справді на знімку.
 * Старий HTML часто не має alt або повторює в ньому заголовок блоку.
 */
import raw from '../../content/image_alts.json';
import type { Lang } from '~/i18n/utils';
import { legacyKey } from './legacyImage';

const alts = raw as unknown as Record<string, Record<Lang, string>>;

/** «…/6bd2aa399dac946d-en-21-1.webp» → «6bd2aa399dac946d», інакше ім'я без хешу й розширення: «main-11». */
export function imageAlt(src: string, lang: Lang, fallback = ''): string {
  const name = (legacyKey(src).split('/').pop() ?? '').replace(/\.\w+$/, '');
  const [, hash = '', rest = name] = name.match(/^([0-9a-f]{16})-(.*)$/) ?? [];
  return (alts[hash] ?? alts[rest])?.[lang] ?? fallback;
}
