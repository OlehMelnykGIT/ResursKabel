/**
 * Санітизація старого HTML під час збірки (sanitize-html).
 * Прибираються всі class/style, inline-шрифти, порожні <p>; посилання нормалізуються
 * в абсолютні від кореня з урахуванням мови.
 */
import sanitizeHtml from 'sanitize-html';
import type { Lang } from '~/i18n/utils';
import { localizePath } from '~/i18n/utils';

const OWN_HOST = /^https?:\/\/(www\.)?resurskabel\.com\.ua/i;

/** Старі відносні посилання (`contacts`, `ru/contacts`, `https://resurskabel.com.ua/…`) → `/contacts` / `/ru/contacts`. */
export function normalizeHref(href: string, lang: Lang): string {
  let h = href.trim();
  if (/^(mailto:|tel:|viber:|#)/i.test(h)) return h;
  if (/^https?:\/\//i.test(h) && !OWN_HOST.test(h)) return h;
  h = h.replace(OWN_HOST, '');
  h = '/' + h.replace(/^\/+/, '');
  h = h.replace(/^\/(ru|uk|ua)(\/|$)/, '/');
  if (h === '/services/all') h = '/';
  return localizePath(h, lang);
}

const isExternal = (href: string) => /^https?:\/\//i.test(href);

/** Inline-фрагмент (вміст абзацу): лише strong, em, a, br. */
export function sanitizeInline(html: string, lang: Lang): string {
  const out = sanitizeHtml(html, {
    allowedTags: ['strong', 'em', 'a', 'br'],
    allowedAttributes: { a: ['href', 'target', 'rel'] },
    transformTags: {
      b: 'strong',
      i: 'em',
      a: (_tag, attribs) => {
        const href = normalizeHref(attribs.href ?? '', lang);
        return {
          tagName: 'a',
          attribs: (isExternal(href)
            ? { href, target: '_blank', rel: 'noopener noreferrer' }
            : { href }) as Record<string, string>,
        };
      },
    },
    exclusiveFilter: (frame) => frame.tag === 'em' && !frame.text.trim(),
  });
  return out
    .replace(/\s+/g, ' ')
    .replace(/(<br\s*\/?>\s*)+$/i, '')
    .trim();
}

/** Розширена санітизація для довгих текстів (terms, cookies, опис категорії). */
export function sanitizeRich(html: string, lang: Lang): string {
  const out = sanitizeHtml(html, {
    allowedTags: [
      'h2',
      'h3',
      'h4',
      'p',
      'ul',
      'ol',
      'li',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'strong',
      'em',
      'a',
      'img',
      'br',
    ],
    allowedAttributes: { a: ['href', 'target', 'rel'], img: ['src', 'alt'] },
    transformTags: {
      h1: 'h2',
      b: 'strong',
      a: (_tag, attribs) => {
        const href = normalizeHref(attribs.href ?? '', lang);
        return {
          tagName: 'a',
          attribs: (isExternal(href)
            ? { href, target: '_blank', rel: 'noopener noreferrer' }
            : { href }) as Record<string, string>,
        };
      },
    },
    exclusiveFilter: (frame) =>
      (frame.tag === 'p' || frame.tag === 'em' || frame.tag === 'strong') &&
      !frame.text.trim() &&
      !frame.mediaChildren.length,
  });
  return out
    .replace(/<p>\s*(<br\s*\/?>\s*)*<\/p>/gi, '')
    .replace(/\n\s*\n/g, '\n')
    .trim();
}

/** Текст без тегів і сутностей (short_description зберігається як `&lt;p&gt;…`). */
export function plainText(html: string): string {
  const decoded = html
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, '&');
  return sanitizeHtml(decoded, { allowedTags: [], allowedAttributes: {} })
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}
