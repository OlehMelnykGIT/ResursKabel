/**
 * Схема content/videos.json — відео сайту (файли в public/video/, імена версіоновані: -01 → -02).
 * kind: 'loop' — фон без звуку (безшовний повтор), 'reel' — ролик 9:16 для стрічки.
 * Спільна для збірки (src/lib/videos.ts) і перевірки check:fast (scripts/check-videos.ts).
 */
import { z } from 'astro/zod';

const text = z.object({ uk: z.string().trim().min(1), ru: z.string().trim().min(1) });
const publicPath = z.string().regex(/^\/video\/[a-z0-9-]+\.(mp4|webp)$/, "шлях /video/<ім'я>.mp4|.webp");

export const videoSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  kind: z.enum(['loop', 'reel']),
  src: publicPath.refine((s) => s.endsWith('.mp4'), 'src — .mp4'),
  poster: publicPath.refine((s) => s.endsWith('.webp'), 'poster — .webp'),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  duration: z.number().positive(),
  hasAudio: z.boolean(),
  title: text,
  caption: text,
});

export const videosSchema = z.array(videoSchema).superRefine((list, ctx) => {
  const seen = new Set<string>();
  for (const [i, v] of list.entries()) {
    if (seen.has(v.id))
      ctx.addIssue({ code: 'custom', path: [i, 'id'], message: `id «${v.id}» повторюється` });
    seen.add(v.id);
  }
});

export type Video = z.infer<typeof videoSchema>;
