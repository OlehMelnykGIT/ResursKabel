/**
 * Налаштування головної (content/home.json) і відгуки (content/reviews.json).
 */
import { z } from 'astro/zod';
import homeRaw from '../../content/home.json';
import reviewsRaw from '../../content/reviews.json';

const both = z.object({ uk: z.string().trim(), ru: z.string().trim() }).strict();

const homeSchema = z
  .object({
    _comment: z.string().optional(),
    heroTitle: both,
    pickupFromKg: z.number().positive().nullable(),
    videoUrl: z.union([z.literal(''), z.url()]),
  })
  .strict();

const reviewSchema = z
  .object({
    name: z.string().trim().min(1),
    company: z.string().trim().optional(),
    city: z.string().trim().optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    text: z.object({ uk: z.string().trim().min(10), ru: z.string().trim().min(10) }).strict(),
    source: z.url().optional(),
  })
  .strict();

const reviewsSchema = z.object({ _comment: z.string().optional(), items: z.array(reviewSchema) }).strict();

function parse<T>(schema: z.ZodType<T>, data: unknown, file: string): T {
  const r = schema.safeParse(data);
  if (!r.success)
    throw new Error(
      `${file}:\n` + r.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n'),
    );
  return r.data;
}

export const homeConfig = parse(homeSchema, homeRaw, 'content/home.json');
export type Review = z.infer<typeof reviewSchema>;
export const reviews: Review[] = parse(reviewsSchema, reviewsRaw, 'content/reviews.json').items;
/** Блок відгуків показується лише від 3 записів. */
export const REVIEWS_MIN = 3;

/** YouTube-посилання → id відео (для youtube-nocookie). */
export function youtubeId(url: string): string | undefined {
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/))([\w-]{11})/);
  return m?.[1];
}
