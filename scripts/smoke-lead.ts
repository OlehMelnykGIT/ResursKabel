/**
 * npm run smoke:lead — ОДНА тестова заявка на бойовий web app (PUBLIC_GAS_URL):
 *   smoke: true → у таблиці рядок «Спам» з «[SMOKE] …», у Telegram «🧪 SMOKE» без кнопок, дашборд не рахує.
 *   З маленьким JPEG (перевіряє Drive і альбом); повтор із тим самим submissionId → той самий id (без дубля).
 * Друкує час відповідей. Ключ форми в лог не потрапляє. Запускати після змін логіки заявок.
 */
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { env, loadEnv } from './lib/env';

loadEnv();
const GAS = env('PUBLIC_GAS_URL');
const KEY = env('PUBLIC_FORM_KEY');
// Окремий секрет для тестових заявок (Script Properties SMOKE_KEY, у .env.local — без PUBLIC_, у сайт не потрапляє)
const SMOKE_KEY = env('SMOKE_KEY');
if (!GAS || !KEY || SMOKE_KEY.length < 16) {
  console.error(
    '✘ smoke:lead: потрібні PUBLIC_GAS_URL, PUBLIC_FORM_KEY і SMOKE_KEY (.env.local або змінні середовища)',
  );
  process.exit(1);
}

const jpeg = await sharp({
  create: { width: 64, height: 48, channels: 3, background: { r: 184, g: 115, b: 51 } },
})
  .jpeg({ quality: 70 })
  .toBuffer();

const submissionId = 'smoke-' + randomUUID();
const body = {
  action: 'lead',
  key: KEY,
  hp: '',
  smoke: true,
  smokeKey: SMOKE_KEY,
  lang: 'uk',
  page: '/smoke',
  referrer: '',
  utm: { source: 'smoke', medium: '', campaign: '', term: '', content: '' },
  type: 'person',
  name: 'SMOKE',
  phone: '+380990000000',
  company: '',
  city: '',
  group: 'pryiom-kabeliu',
  weight: '1',
  pickup: false,
  product: '',
  comment: `npm run smoke:lead ${new Date().toISOString()}`,
  photos: [{ name: 'smoke.jpg', mime: 'image/jpeg', data: jpeg.toString('base64') }],
  turnstile: '',
  submissionId,
};

async function send(): Promise<{ res: { ok?: boolean; id?: string; error?: string }; ms: number }> {
  const t = Date.now();
  const r = await fetch(GAS, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body),
    redirect: 'follow',
    signal: AbortSignal.timeout(60_000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return { res: (await r.json()) as { ok?: boolean; id?: string; error?: string }, ms: Date.now() - t };
}

try {
  const a = await send();
  if (!a.res.ok || !/^RK-\d{4}-\d{4}$/.test(a.res.id ?? '')) {
    console.error(`✘ smoke:lead: заявка не прийнята (${a.ms} мс): ${JSON.stringify(a.res)}`);
    if (a.res.error === 'key')
      console.error('  PUBLIC_FORM_KEY не збігається з FORM_KEY у Script Properties');
    if (a.res.error === 'rate') console.error('  ліміт 3 заявки / 10 хв з номера +380990000000 — зачекайте');
    process.exit(1);
  }
  console.log(`✓ заявка ${a.res.id} (${a.ms} мс, 1 фото, статус «Спам», [SMOKE])`);
  const b = await send();
  if (b.res.id !== a.res.id) {
    console.error(
      `✘ smoke:lead: повтор із тим самим submissionId дав ${JSON.stringify(b.res)} — можливий дубль`,
    );
    process.exit(1);
  }
  console.log(`✓ повтор із тим самим submissionId → той самий ${b.res.id} (${b.ms} мс)`);
  console.log('  Перевірте: рядок у «Заявки», папку з фото на Drive, «🧪 SMOKE» у групі Telegram.');
} catch (e) {
  console.error(`✘ smoke:lead: ${(e as Error).message}`);
  process.exit(1);
}
