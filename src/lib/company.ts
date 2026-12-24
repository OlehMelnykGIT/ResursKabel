/** Володілець персональних даних (content/company.json) — для юридичних документів. */
import { z } from 'astro/zod';
import raw from '../../content/company.json';

const name = z.string().trim().min(1);
const schema = z
  .object({ _comment: z.string().optional(), name: z.object({ uk: name, ru: name }).strict() })
  .strict();

export const company = schema.parse(raw);
