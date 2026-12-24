/**
 * Логіка форми заявки (LeadForm.astro). Без JS форма працює одним кроком (усі поля видно).
 *
 * Відправка — у Google Apps Script web app: fetch POST, Content-Type text/plain (без CORS-preflight),
 * тіло — JSON за контрактом API (apps-script/README.md → «Контракт API»; збирає buildLeadPayload()).
 * Фото стискаються в браузері (довша сторона 1600 px, JPEG 0.8).
 * Якщо URL не задано (PUBLIC_GAS_URL порожній) — тестовий режим: нічого не надсилається, дані — у консоль.
 */
import { readAttribution, track, UTM_KEYS, locationOf } from './analytics';

export const MAX_FILES = 5;
/** Ліміт сервера: усі фото разом — до 8 МБ у base64 (≈ 6 МБ файлів). */
export const MAX_TOTAL_B64 = 8 * 1024 * 1024;
const PHOTO_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
export const MAX_SIDE = 1600;
export const JPEG_QUALITY = 0.8;
const PHONE_RE = /^\+38 \(0\d{2}\) \d{3} \d{2} \d{2}$/;

/** Маска +38 (0XX) XXX XX XX */
export function formatPhone(raw: string): string {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('380')) d = d.slice(2);
  else if (d.startsWith('38')) d = d.slice(2);
  else if (d.startsWith('80')) d = d.slice(1);
  if (d && !d.startsWith('0')) d = '0' + d;
  // Поле вже містить «+38 (0», а людина набирає номер з нуля: «0» + «050…» → «050…»
  d = d.replace(/^00/, '0');
  d = d.slice(0, 10);
  let out = '+38';
  if (d.length) out += ' (' + d.slice(0, 3);
  if (d.length >= 3) out += ')';
  if (d.length > 3) out += ' ' + d.slice(3, 6);
  if (d.length > 6) out += ' ' + d.slice(6, 8);
  if (d.length > 8) out += ' ' + d.slice(8, 10);
  return out;
}

export interface PhotoPayload {
  name: string;
  type: string;
  size: number;
  data: string; // base64 без префікса data:
}

const blobToBase64 = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });

/**
 * Стискає фото: довша сторона ≤ 1600 px, JPEG 0.8. HEIC/HEIF — якщо браузер уміє його декодувати
 * (Safari), конвертується в JPEG; інакше відправляється як є.
 */
export async function compressPhoto(file: File): Promise<PhotoPayload> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.fillStyle = '#fff'; // прозорий PNG → білий фон
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', JPEG_QUALITY));
    if (!blob) throw new Error('toBlob failed');
    // Якщо «стиснене» вийшло більшим за оригінал (малі JPEG) — лишаємо оригінал
    const useOriginal = blob.size >= file.size && /^image\/jpe?g$/i.test(file.type);
    const out = useOriginal ? file : blob;
    return {
      name: useOriginal ? file.name : file.name.replace(/\.[^.]+$/, '') + '.jpg',
      type: useOriginal ? file.type : 'image/jpeg',
      size: out.size,
      data: await blobToBase64(out),
    };
  } catch {
    // Браузер не вміє декодувати (напр. HEIC у Chrome) — як є
    return {
      name: file.name,
      type: file.type || 'application/octet-stream',
      size: file.size,
      data: await blobToBase64(file),
    };
  }
}

/** «+38 (050) 111 22 33» → «+380501112233» (сервер нормалізує й сам, але шлемо вже чистий). */
export function toE164(masked: string): string {
  const d = masked.replace(/\D/g, '');
  return d.length === 12 && d.startsWith('380') ? '+' + d : masked;
}

/** Тіло POST-запиту за контрактом API. */
export interface LeadPayload {
  action: 'lead';
  key: string;
  hp: string;
  lang: 'uk' | 'ru';
  page: string;
  referrer: string;
  utm: Record<'source' | 'medium' | 'campaign' | 'term' | 'content', string>;
  type: 'person' | 'company';
  name: string;
  phone: string;
  company: string;
  city: string;
  group: string;
  weight: string;
  pickup: boolean;
  product: string;
  comment: string;
  photos: { name: string; mime: string; data: string }[];
  turnstile: string;
  /** Один на відкриту форму: повторне надсилання після обриву мережі не створить дубль. */
  submissionId: string;
}

/**
 * «Як часто здаєте?» — поки що рядком у коментарі (CRM українською, тож і для RU-форми).
 * Окреме поле frequency з'явиться разом зі змінами в apps-script/.
 */
const FREQUENCY: Record<string, string> = {
  once: 'разово',
  regular: 'регулярно',
  company: 'підприємство',
};

/** Випадковий ідентифікатор відправки (UUID, якщо браузер уміє). */
export function newSubmissionId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  return 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
}

/** Поля форми → тіло запиту. `fd` — FormData форми (у формі два поля city: крок 1 і варіант без кроків). */
export function buildLeadPayload(
  fd: FormData,
  photos: PhotoPayload[],
  key: string,
  submissionId = newSubmissionId(),
): LeadPayload {
  const get = (k: string) => {
    for (const v of fd.getAll(k)) if (typeof v === 'string' && v.trim()) return v.trim();
    return '';
  };
  const isCompany = get('clientType') === 'company';
  return {
    action: 'lead',
    key: key || get('key'),
    hp: get('website'),
    lang: get('lang') === 'ru' ? 'ru' : 'uk',
    page: get('page'),
    referrer: get('referrer'),
    utm: {
      source: get('utm_source'),
      medium: get('utm_medium'),
      campaign: get('utm_campaign'),
      term: get('utm_term'),
      content: get('utm_content'),
    },
    type: isCompany ? 'company' : 'person',
    name: get('name'),
    phone: toE164(get('phone')),
    company: isCompany ? get('company') : '',
    city: get('city'),
    group: get('group'),
    weight: get('weight'),
    pickup: get('pickup') === 'yes',
    product: get('product'),
    comment: [FREQUENCY[get('frequency')] && `Як часто здає: ${FREQUENCY[get('frequency')]}`, get('comment')]
      .filter(Boolean)
      .join('\n'),
    photos: photos.map((p) => ({ name: p.name, mime: p.type, data: p.data })),
    turnstile: get('cf-turnstile-response'),
    submissionId,
  };
}

type Msgs = Record<string, string>;

/** Скільки чекати на токен Turnstile, якщо «Надіслати» натиснули раніше, ніж пройшла перевірка. */
const TURNSTILE_WAIT_MS = 10_000;
type TurnstileApi = { reset(widget: HTMLElement): void };

export function initLeadForm(form: HTMLFormElement): void {
  const msgs = JSON.parse(form.dataset.msgs ?? '{}') as Msgs;
  const endpoint = () => form.dataset.endpoint ?? '';
  const formKey = form.dataset.key ?? '';
  // Той самий id для повторних спроб цієї форми; новий — після успішної відправки.
  let submissionId = newSubmissionId();
  const $ = <T extends Element = HTMLElement>(sel: string) => form.querySelector<T>(sel);
  const phone = $<HTMLInputElement>('[data-phone-mask]')!;
  const phoneError = $<HTMLElement>('[data-phone-error]')!;
  const photos = $<HTMLInputElement>('[data-photos]');
  const photosLabel = $<HTMLElement>('[data-photos-label]');
  const photosDefault = photosLabel?.textContent ?? '';
  const errorBox = $<HTMLElement>('[data-form-error]')!;
  const fallback = $<HTMLElement>('[data-form-fallback]');
  const status = $<HTMLElement>('[data-success]')!;
  const statusText = $<HTMLElement>('[data-success-text]')!;
  const submit = $<HTMLButtonElement>('[data-submit]')!;
  const submitText = $<HTMLElement>('[data-submit-text]')!;
  const idleText = submitText.textContent ?? '';
  const company = $<HTMLElement>('[data-company-field]');
  const stepped = form.hasAttribute('data-steps');

  /* --------------------------------------------- Turnstile (якщо задано ключ) */
  const widget = $<HTMLElement>('.cf-turnstile');
  /** Не дочекались (Cloudflare заблоковано) — шлемо без токена: сервер відповість, а форма покаже телефон. */
  const waitForToken = async () => {
    const until = Date.now() + TURNSTILE_WAIT_MS;
    while (!$<HTMLInputElement>('[name="cf-turnstile-response"]')?.value && Date.now() < until)
      await new Promise((r) => setTimeout(r, 200));
  };
  /** Токен одноразовий: після відмови сервера для повторної спроби потрібен новий. */
  const resetToken = () => {
    if (widget) (window as { turnstile?: TurnstileApi }).turnstile?.reset(widget);
  };

  form.classList.add('is-enhanced');
  const page = $<HTMLInputElement>('input[name=page]');
  if (page) page.value = location.pathname;

  // Атрибуція (UTM першого входу, referrer)
  const attr = readAttribution();
  for (const k of [...UTM_KEYS, 'referrer'] as const) {
    const input = $<HTMLInputElement>(`input[name=${k}]`);
    if (input && attr?.[k]) input.value = attr[k]!;
  }

  /* ------------------------------------------------------------- кроки */
  const go = (step: 1 | 2) => {
    form.dataset.current = String(step);
    const first = form.querySelector<HTMLElement>(
      `[data-step="${step}"] :is(select, input:not([type=hidden]):not([tabindex="-1"]), textarea)`,
    );
    first?.focus({ preventScroll: true });
    form.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  if (stepped) {
    form.dataset.current = '1';
    $('[data-next]')?.addEventListener('click', () => {
      const err = checkFiles();
      if (err) return showError(err);
      clearError();
      go(2);
      track('form_step_2', { group: groupValue(), location: locationOf(form) });
    });
    $('[data-back]')?.addEventListener('click', () => go(1));
  }

  /* ----------------------------------------------------- тип клієнта */
  const syncCompany = () => {
    const isCompany = $<HTMLInputElement>('input[name=clientType]:checked')?.value === 'company';
    if (company) company.hidden = !isCompany;
  };
  form.querySelectorAll('input[name=clientType]').forEach((r) => r.addEventListener('change', syncCompany));
  // «Як часто здаєте?» → «Підприємство»: на кроці 2 одразу тип «Компанія» з полем назви
  const frequency = $<HTMLSelectElement>('select[name=frequency]');
  const syncFrequency = () => {
    if (frequency?.value === 'company')
      $<HTMLInputElement>('input[name=clientType][value=company]')!.checked = true;
    syncCompany();
  };
  frequency?.addEventListener('change', syncFrequency);
  syncFrequency(); // могли вибрати ще до запуску скрипта

  const groupValue = () => $<HTMLSelectElement>('select[name=group]')?.value ?? '';

  /* ------------------------------------------------------------ телефон */
  const setPhoneError = (msg: string) => {
    phoneError.textContent = msg;
    phoneError.hidden = !msg;
    if (msg) phone.setAttribute('aria-invalid', 'true');
    else phone.removeAttribute('aria-invalid');
  };
  phone.addEventListener('focus', () => {
    if (!phone.value) phone.value = '+38 (0';
  });
  phone.addEventListener('input', () => {
    phone.value = formatPhone(phone.value);
    if (PHONE_RE.test(phone.value)) setPhoneError('');
  });
  phone.addEventListener('blur', () => {
    if (phone.value === '+38 (0' || phone.value === '+38') phone.value = '';
  });

  /* --------------------------------------------------------------- фото */
  const showError = (msg: string) => {
    errorBox.textContent = msg;
    errorBox.hidden = false;
  };
  const clearError = () => {
    errorBox.hidden = true;
    errorBox.textContent = '';
    if (fallback) fallback.hidden = true;
  };
  /** Збій сервера чи мережі: текст + кнопки «Подзвонити» / Viber / Telegram. */
  const showServerError = () => {
    showError(msgs.server || msgs.error || '');
    if (fallback) fallback.hidden = false;
  };
  const checkFiles = (): string | null => {
    const n = photos?.files?.length ?? 0;
    return n > MAX_FILES ? (msgs.tooMany ?? '') : null;
  };
  photos?.addEventListener('change', () => {
    clearError();
    const n = photos.files?.length ?? 0;
    if (photosLabel)
      photosLabel.textContent = n ? (msgs.selected ?? '').replace('{n}', String(n)) : photosDefault;
    const err = checkFiles();
    if (err) showError(err);
  });

  const setBusy = (busy: boolean, text?: string) => {
    submit.disabled = busy;
    submit.querySelector('[data-icon-idle]')?.toggleAttribute('hidden', busy);
    submit.querySelector('[data-icon-busy]')?.toggleAttribute('hidden', !busy);
    submitText.textContent = busy ? (text ?? msgs.sending ?? '') : idleText;
  };

  const done = (kind: 'success' | 'test') => {
    form
      .querySelectorAll<HTMLInputElement>(
        'input:not([type=hidden]),select,textarea,[data-submit],[data-back]',
      )
      .forEach((el) => (el.disabled = true));
    status.dataset.state = kind;
    statusText.textContent = kind === 'success' ? (msgs.success ?? '') : (msgs.testMode ?? '');
    submit.hidden = true;
    form.querySelector('[data-after-success]')?.removeAttribute('hidden');
  };

  /* ---------------------------------------------------------- відправка */
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearError();
    if (!phone.value || phone.value === '+38 (0') {
      setPhoneError(msgs.phoneEmpty ?? '');
      if (stepped) form.dataset.current = '2';
      phone.focus();
      return;
    }
    if (!PHONE_RE.test(phone.value)) {
      setPhoneError(msgs.phone ?? '');
      if (stepped) form.dataset.current = '2';
      phone.focus();
      return;
    }
    const fileErr = checkFiles();
    if (fileErr) return showError(fileErr);

    const files = Array.from(photos?.files ?? []);
    setBusy(true, files.length ? msgs.compressing : msgs.sending);
    try {
      const photosPayload: PhotoPayload[] = [];
      for (const f of files) photosPayload.push(await compressPhoto(f));
      const total = photosPayload.reduce((s, p) => s + p.data.length, 0);
      if (total > MAX_TOTAL_B64) {
        showError(msgs.tooBig ?? '');
        return;
      }
      if (photosPayload.some((p) => !PHOTO_MIMES.includes(p.type))) {
        showError(msgs.fileType ?? msgs.error ?? '');
        return;
      }

      if (widget && endpoint()) await waitForToken();
      const payload = buildLeadPayload(new FormData(form), photosPayload, formKey, submissionId);

      const url = endpoint();
      if (!url) {
        // Тестовий режим: PUBLIC_GAS_URL не задано
        console.info('[Тестовий режим] Заявку НЕ надіслано. Дані:', {
          ...payload,
          photos: photosPayload.map(({ name, type, size }) => ({ name, type, size })),
        });
        done('test');
        return;
      }

      setBusy(true, msgs.sending);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; id?: string };
      if (!res.ok || !json.ok) {
        resetToken();
        // Коди помилок — контракт API: phone | files | rate | server | key
        const byCode: Record<string, string | undefined> = {
          phone: msgs.phone,
          files: msgs.files,
          rate: msgs.rate,
        };
        if (json.error === 'phone') {
          setPhoneError(msgs.phone ?? '');
          if (stepped) form.dataset.current = '2';
        }
        const text = byCode[json.error ?? ''];
        if (text) showError(text);
        else showServerError(); // server, key, невідома відповідь
        return;
      }
      submissionId = newSubmissionId();
      done('success');
      track('generate_lead', {
        group: payload.group || (payload.product ? 'equipment' : ''),
        lead_type: payload.product ? 'equipment' : 'photo_estimate',
        location: locationOf(form),
        photos: photosPayload.length,
      });
    } catch {
      resetToken();
      showServerError(); // мережа або тайм-аут
    } finally {
      if (!status.dataset.state) setBusy(false);
      else submit.disabled = true;
    }
  });
}

for (const form of document.querySelectorAll<HTMLFormElement>('[data-lead-form]')) initLeadForm(form);
