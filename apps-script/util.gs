/**
 * util.gs — константи, схема аркушів і спільні допоміжні функції.
 * Ресурс Кабель — CRM на Google Таблицях.
 */

const BOOT_AT = Date.now(); // початок завантаження коду — для заміру глобальної ініціалізації в tickReport_()
const TZ = 'Europe/Kyiv';
const YEAR_FMT = 'yyyy';

const SH = {
  LEADS: 'Заявки',
  EQUIP: 'Обладнання',
  PRICES: 'Прайс',
  PRICE_HISTORY: 'Історія цін',
  DICT: 'Довідники',
  DASH: 'Дашборд',
  LOG: 'Журнал',
  SETTINGS: 'Налаштування',
  HELP: 'Інструкція', // як користуватися таблицею; створює setup() (help.gs)
  INBOX: 'Вхідні',
  STORE: 'Службове', // прихований: великі службові значення (знімок прайсу), щоб не займали місце черги в Script Properties // прихований: сюди сайт дописує заявки, syncInbox_() переносить їх у «Заявки»/«Обладнання»
};

const FMT = {
  DT: 'dd.mm.yyyy hh:mm',
  D: 'dd.mm.yyyy',
  MONEY: '#,##0 "₴"',
  KG: '#,##0 "кг"',
  MIN: '#,##0',
  TEXT: '@',
};

// ---- Довідники (початкові значення; у таблиці їх можна доповнювати) ----
const LEAD_STATUSES = ['Нова', "Зв'язались", 'Оцінено', 'Узгоджено', 'Оплачено', 'Відмова', 'Спам'];
const LEAD_ACTIVE = ['Нова', "Зв'язались", 'Оцінено', 'Узгоджено'];
const EQ_STATUSES = ['Нова', 'Консультація', 'КП надіслано', 'Переговори', 'Продано', 'Відмова'];
const SOURCES = [
  'Форма сайту',
  'Дзвінок',
  'Viber',
  'Telegram',
  'WhatsApp',
  'Instagram',
  'OLX',
  'Prozorro',
  'Партнер',
  'Повторний',
  'Інше',
];
const REASONS = [
  'Дорого',
  'Низька ціна в нас',
  'Далеко',
  'Малий обсяг',
  'Не наш матеріал',
  'Продали іншим',
  'Не відповідає',
  'Інше',
];
const CLIENT_TYPES = ['Фізособа', 'Компанія'];
// slug, назва UK, назва RU, порядок. Slug = URL сторінки послуги на сайті.
const GROUPS_DEFAULT = [
  ['pryiom-kabeliu', 'Прийом кабелю', 'Прием кабеля', 1],
  ['pryiom-transformatoriv', 'Прийом трансформаторів', 'Прием трансформаторов', 2],
  ['pryiom-elektrodvyhuniv', 'Прийом електродвигунів', 'Прием электродвигателей', 3],
  ['pryiom-kolorovykh-metaliv', 'Прийом кольорових металів', 'Прием цветных металлов', 4],
  [
    'pryiom-elektrotekhnichnoho-brukhtu',
    'Прийом електротехнічного брухту',
    'Прием электротехнического лома',
    5,
  ],
  ['obladnannya', 'Обладнання для переробки', 'Оборудование для переработки', 6],
  ['inshe', 'Інше', 'Другое', 7],
];
const EQUIP_GROUP_SLUG = 'obladnannya';
const OTHER_GROUP_SLUG = 'inshe';

// ---- Схема колонок ----
// k — ключ у коді, h — заголовок, w — ширина, f — формат, p — службова (сірий фон + захист-попередження),
// list — іменований діапазон для випадного списку, check — прапорець.
function c_(k, h, w, o) {
  return Object.assign({ k: k, h: h, w: w }, o || {});
}

const LEAD_COLS = [
  c_('id', '№', 115, { p: true }), // A
  c_('created', 'Створено', 125, { p: true, f: FMT.DT }), // B
  c_('source', 'Джерело', 115, { list: 'LIST_SOURCES' }), // C
  c_('utm', 'UTM', 160, { p: true }), // D
  c_('type', 'Тип', 95, { list: 'LIST_TYPES' }), // E
  c_('name', "Ім'я", 130), // F
  c_('phone', 'Телефон', 130, { f: FMT.TEXT, phone: true }), // G
  c_('company', 'Компанія', 140), // H
  c_('city', 'Місто / звідки забрати', 170), // I
  c_('group', 'Що здає', 190, { list: 'LIST_GROUPS' }), // J
  c_('weight', 'Орієнтовна вага, кг', 110, { f: FMT.KG, num: true }), // K
  c_('pickup', 'Потрібен вивіз', 85, { check: true }), // L
  c_('photos', 'Фото', 95, { p: true }), // M
  c_('status', 'Статус', 120, { list: 'LIST_STATUSES' }), // N
  c_('manager', 'Відповідальний', 130, { list: 'LIST_MANAGERS' }), // O
  c_('taken', 'Взято в роботу', 125, { f: FMT.DT, date: true }), // P
  c_('respMin', 'Час відповіді, хв', 95, { p: true, f: FMT.MIN }), // Q
  c_('offer', 'Запропонована ціна, грн/кг', 115, { num: true }), // R
  c_('factWeight', 'Фактична вага, кг', 110, { f: FMT.KG, num: true }), // S
  c_('amount', 'Сума угоди, ₴', 120, { f: FMT.MONEY, num: true }), // T
  c_('reason', 'Причина відмови', 150, { list: 'LIST_REASONS' }), // U
  c_('nextContact', 'Наступний контакт', 115, { f: FMT.D, date: true }), // V
  c_('comment', 'Коментар', 260), // W
  c_('page', 'Сторінка / мова', 190, { p: true }), // X
  c_('modified', 'Змінено', 125, { p: true, f: FMT.DT }), // Y
  c_('paidAt', 'Дата оплати', 125, { p: true, f: FMT.DT }), // Z — додано: для «вчорашніх угод», дашборду і фільтра «Оплачено за місяць»
];

const EQ_COLS = [
  c_('id', '№', 115, { p: true }),
  c_('created', 'Створено', 125, { p: true, f: FMT.DT }),
  c_('source', 'Джерело', 115, { list: 'LIST_SOURCES' }),
  c_('utm', 'UTM', 160, { p: true }),
  c_('type', 'Тип', 95, { list: 'LIST_TYPES' }),
  c_('name', "Ім'я", 130),
  c_('phone', 'Телефон', 130, { f: FMT.TEXT, phone: true }),
  c_('company', 'Компанія', 140),
  c_('city', 'Місто / звідки забрати', 170),
  c_('group', 'Що здає', 170, { list: 'LIST_GROUPS' }),
  c_('weight', 'Орієнтовна вага, кг', 110, { f: FMT.KG, num: true }),
  c_('pickup', 'Потрібен вивіз', 85, { check: true }),
  c_('photos', 'Фото', 95, { p: true }),
  c_('model', 'Модель', 170),
  c_('status', 'Статус', 130, { list: 'LIST_EQ_STATUSES' }),
  c_('manager', 'Відповідальний', 130, { list: 'LIST_MANAGERS' }), // додано: потрібне для кнопки «Беру»
  c_('kpSum', 'Сума КП, ₴', 120, { f: FMT.MONEY, num: true }),
  c_('kpDate', 'Дата КП', 110, { f: FMT.D, date: true }),
  c_('reason', 'Причина відмови', 150, { list: 'LIST_REASONS' }),
  c_('comment', 'Коментар', 260),
  c_('page', 'Сторінка / мова', 190, { p: true }),
  c_('modified', 'Змінено', 125, { p: true, f: FMT.DT }),
];

const PRICE_HEADER_ROW = 2; // рядок 1 — «Ціни оновлено: …»
const PRICE_COLS = [
  c_('price', 'Ціна, грн/кг', 115, { num: true }), // A
  c_('from', 'Від', 70, { num: true }), // B
  c_('to', 'До', 70, { num: true }), // C
  c_('nameUk', 'Назва (UK)', 230), // D
  c_('group', 'Група', 170, { list: 'LIST_GROUPS' }), // E
  c_('show', 'Показувати', 85, { check: true }), // F
  c_('home', 'На головну', 85, { check: true }), // G
  c_('noteUk', 'Примітка (UK)', 140), // H
  c_('nameRu', 'Назва (RU)', 200), // I
  c_('noteRu', 'Примітка (RU)', 130), // J
  c_('sort', 'Порядок', 70, { num: true }), // K
  c_('id', 'ID', 90, { p: true }), // L
  c_('card', 'На картці', 85, { check: true }), // M — додано: ціна цієї позиції на картці послуги (сайт уже це використовує)
];

const HISTORY_COLS = [
  c_('at', 'Дата-час', 130, { f: FMT.DT }),
  c_('who', 'Хто змінив', 190),
  c_('id', 'ID', 70),
  c_('name', 'Назва', 230),
  c_('field', 'Поле', 70),
  c_('before', 'Було', 80),
  c_('after', 'Стало', 80),
];

const LOG_COLS = [
  c_('at', 'Дата-час', 130, { f: FMT.DT }),
  c_('level', 'Рівень', 70),
  c_('event', 'Подія', 170),
  c_('details', 'Деталі', 600),
];

// «Вхідні»: сирі заявки з сайту. Рядки лише дописуються (appendRow), змінюються тільки колонки стану G–J.
const INBOX_COLS = [
  c_('received', 'Отримано', 130, { f: FMT.DT }), // A
  c_('id', '№', 115), // B
  c_('kind', 'Тип', 50), // C — RK / EQ
  c_('data', 'Дані', 400), // D — JSON заявки (без байтів фото)
  c_('folder', 'Папка фото', 160), // E
  c_('photos', 'Фото, шт', 60), // F
  c_('state', 'Стан', 95), // G — нова / перенесено / помилка
  c_('movedAt', 'Перенесено', 130, { f: FMT.DT }), // H
  c_('row', 'Рядок у «Заявках»', 90), // I
  c_('error', 'Помилка', 300), // J
];
const INBOX_NEW = 'нова',
  INBOX_DONE = 'перенесено',
  INBOX_ERR = 'помилка';

function colIndex_(cols) {
  const m = {};
  cols.forEach(function (c, i) {
    m[c.k] = i + 1;
  });
  return m;
}
const LC = colIndex_(LEAD_COLS);
const EC = colIndex_(EQ_COLS);
const PC = colIndex_(PRICE_COLS);
const IC = colIndex_(INBOX_COLS);

/** Буква колонки за номером (1 → A). */
function colLetter_(n) {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

// ---- Властивості скрипта (секрети + службовий стан) ----
function props_() {
  return PropertiesService.getScriptProperties();
}
function prop_(k, def) {
  const v = props_().getProperty(k);
  return v === null || v === '' ? (def === undefined ? '' : def) : v;
}
function setProp_(k, v) {
  props_().setProperty(k, String(v));
}
function jsonProp_(k, def) {
  try {
    const v = props_().getProperty(k);
    return v ? JSON.parse(v) : def;
  } catch (e) {
    return def;
  }
}
function setJsonProp_(k, v) {
  props_().setProperty(k, JSON.stringify(v));
}
function isTestEnv_() {
  return prop_('ENV', 'prod') === 'test';
}
function tgButtonsOn_() {
  return String(prop_('TG_BUTTONS', 'false')).toLowerCase() === 'true';
}

// ---- Службове сховище (прихований аркуш) ----
// Script Properties — 500 КБ на все, і там тепер черга заявок (IN_…). Великі службові значення — сюди:
// рядок = ключ, змінено, JSON частинами по 40 000 символів (межа клітинки — 50 000).
const STORE_CHUNK = 40000;

function storeSheet_() {
  const ss = ss_();
  let sh = ss.getSheetByName(SH.STORE);
  if (!sh) {
    sh = ss.insertSheet(SH.STORE);
    sh.getRange(1, 1, 1, 3).setValues([['Ключ', 'Змінено', 'Значення (JSON, частинами)']]);
    sh.setFrozenRows(1);
    sh.hideSheet();
  }
  return sh;
}

function storeRow_(sh, key) {
  if (sh.getLastRow() < 2) return 0;
  const keys = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < keys.length; i++) if (keys[i][0] === key) return i + 2;
  return 0;
}

/** Значення з «Службового»; старі версії тримали його в Script Properties — переносить звідти й видаляє. */
function storeGet_(key, def) {
  const sh = ss_().getSheetByName(SH.STORE);
  const r = sh ? storeRow_(sh, key) : 0;
  if (r) {
    const parts = sh.getRange(r, 3, 1, Math.max(1, sh.getLastColumn() - 2)).getValues()[0];
    const json = parts.join('');
    if (!json) return def;
    try {
      return JSON.parse(json);
    } catch (e) {
      console.error('storeGet_ ' + key + ': ' + e);
      return def;
    }
  }
  const old = prop_(key, null);
  if (old !== null && old !== undefined) {
    try {
      const v = JSON.parse(old);
      storeSet_(key, v);
      props_().deleteProperty(key);
      return v;
    } catch (e) {
      /* не JSON — лишаємо як є */
    }
  }
  return def;
}

function storeSet_(key, value) {
  const sh = storeSheet_();
  const json = JSON.stringify(value);
  const parts = [];
  for (let i = 0; i < json.length; i += STORE_CHUNK) parts.push(json.slice(i, i + STORE_CHUNK));
  if (!parts.length) parts.push('');
  let r = storeRow_(sh, key);
  if (!r) r = sh.getLastRow() + 1;
  const width = Math.max(parts.length, sh.getLastColumn() - 2, 1);
  if (sh.getMaxColumns() < width + 2)
    sh.insertColumnsAfter(sh.getMaxColumns(), width + 2 - sh.getMaxColumns());
  if (sh.getMaxRows() < r) sh.insertRowsAfter(sh.getMaxRows(), r - sh.getMaxRows() + 10);
  const row = [key, new Date()].concat(parts);
  while (row.length < width + 2) row.push('');
  sh.getRange(r, 1, 1, row.length).setValues([row]);
}

function storeDelete_(key) {
  const sh = ss_().getSheetByName(SH.STORE);
  const r = sh ? storeRow_(sh, key) : 0;
  if (r) sh.getRange(r, 2, 1, Math.max(2, sh.getLastColumn() - 1)).clearContent();
  props_().deleteProperty(key);
}

// ---- Блокування ----
/** Позначка «блокування зайняте» для withLock_(fn, { skipIfBusy: true }). */
const LOCK_BUSY = { busy: true };

/**
 * Виконує fn під блокуванням скрипту.
 *   opts — число (таймаут, мс) або { timeout, flush, skipIfBusy }:
 *   flush: true — SpreadsheetApp.flush() перед releaseLock(). Потрібно лише там, де fn змінює таблицю:
 *     Apps Script відкладає зміни таблиці в чергу, і без flush() вони можуть застосуватися вже після того,
 *     як блокування взяло інше виконання (так губилися одночасні заявки 24.12.2026).
 *     Де лише Script Properties чи кеш (номер заявки, ліміти, черга Telegram) — без flush(): він повільний.
 *     Зміни таблиці (flush: true) — під блокуванням документа, решта — під блокуванням скрипту: перенесення
 *     заявок чи кнопка «Беру» можуть тримати таблицю кілька секунд, а номер нової заявки чекати на них не мусить.
 *   skipIfBusy: true — якщо блокування не вдалося взяти за timeout, повернути LOCK_BUSY замість помилки.
 */
function withLock_(fn, opts) {
  opts = typeof opts === 'number' ? { timeout: opts } : opts || {};
  const lock = (opts.flush && LockService.getDocumentLock()) || LockService.getScriptLock();
  const timeout = opts.timeout || 25000;
  if (opts.skipIfBusy) {
    if (!lock.tryLock(timeout)) return LOCK_BUSY;
  } else lock.waitLock(timeout);
  let done = false;
  try {
    const res = fn();
    done = true;
    return res;
  } finally {
    try {
      if (opts.flush) SpreadsheetApp.flush();
    } catch (e) {
      // Зміни не застосувалися — це помилка. Але якщо впала сама fn(), її помилка важливіша.
      if (done) throw e;
      console.error('withLock_: flush: ' + e);
    } finally {
      lock.releaseLock();
    }
  }
}

// ---- Аркуші ----
function ss_() {
  return SpreadsheetApp.getActive();
}
function sheet_(name) {
  const sh = ss_().getSheetByName(name);
  if (!sh) throw new Error('Немає аркуша «' + name + '». Запустіть setup().');
  return sh;
}

/** Номер рядка за ID у колонці A (або 0). */
/** Усі рядки з цим номером (колонка A). Більше одного — дубль номера, змінювати нічого не можна. */
function findRowsById_(sh, id) {
  if (!id) return [];
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh
    .getRange(2, 1, last - 1, 1)
    .createTextFinder(String(id))
    .matchEntireCell(true)
    .findAll()
    .map(function (c) {
      return c.getRow();
    });
}

/** Чи є в рядку дані. Прапорець FALSE і формула «Час відповіді» — не дані. */
function rowHasData_(vals, cols) {
  return cols.some(function (c, i) {
    if (c.k === 'respMin') return false;
    if (c.check) return vals[i] === true;
    return vals[i] !== '' && vals[i] !== null && vals[i] !== undefined;
  });
}

/** Номери порожніх рядків серед даних (вільні рядки під останнім записом — не рахуються). */
function blankRows_(sh, cols) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  const blank = [];
  let lastData = 1;
  sh.getRange(2, 1, last - 1, cols.length)
    .getValues()
    .forEach(function (r, i) {
      if (rowHasData_(r, cols)) lastData = i + 2;
      else blank.push(i + 2);
    });
  return blank.filter(function (r) {
    return r < lastData;
  });
}

/** Рядок як об'єкт {key: value}. */
function rowObj_(sh, row, cols) {
  const vals = sh.getRange(row, 1, 1, cols.length).getValues()[0];
  const o = { _row: row };
  cols.forEach(function (c, i) {
    o[c.k] = vals[i];
  });
  return o;
}

// ---- Рядки, числа, телефони ----
function str_(v, max) {
  let s = v === null || v === undefined ? '' : String(v);
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
  return max && s.length > max ? s.slice(0, max) : s;
}

/** Число з комірки або тексту («12,5» → 12.5). Порожнє/нечислове → null. */
function num_(v) {
  if (v === '' || v === null || v === undefined) return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const s = String(v).replace(/\s/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

/** Нормалізує український номер до +380XXXXXXXXX або повертає ''. */
function normalizePhone_(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length === 12 && d.indexOf('380') === 0) d = d;
  else if (d.length === 11 && d.indexOf('80') === 0) d = '3' + d;
  else if (d.length === 10 && d.charAt(0) === '0') d = '38' + d;
  else if (d.length === 9) d = '380' + d;
  else return '';
  return /^380\d{9}$/.test(d) ? '+' + d : '';
}

/** +380989898949 → +380 98 989 89 49 */
function fmtPhone_(p) {
  const s = String(p || '');
  if (!/^\+380\d{9}$/.test(s)) return s;
  return '+380 ' + s.slice(4, 6) + ' ' + s.slice(6, 9) + ' ' + s.slice(9, 11) + ' ' + s.slice(11, 13);
}

/** +380989898949 → +38098***8949 (для журналу). */
function maskPhone_(p) {
  const s = String(p || '');
  return s.length >= 10 ? s.slice(0, 6) + '***' + s.slice(-4) : '***';
}
/** Маскує всі телефони в довільному тексті. */
function maskPhones_(text) {
  return String(text || '').replace(/\+?\d[\d\s\-()]{8,}\d/g, function (m) {
    const n = normalizePhone_(m);
    if (n) return maskPhone_(n);
    const d = m.replace(/\D/g, '');
    return d.length >= 9 ? '***' + d.slice(-4) : m;
  });
}

/**
 * Текст від клієнта для запису в клітинку. Рядок, що починається з = + - @ (або табуляції/повернення каретки),
 * Таблиці сприйняли б як формулу (=IMPORTXML(…) міг би вивести телефони клієнтів назовні) — додаємо апостроф.
 */
function cellText_(s) {
  const v = s === null || s === undefined ? '' : String(s);
  return /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
}

/** 12345.6 → «12 346» */
function fmtInt_(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function escHtml_(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---- Дата й час (Київ) ----
function fmtDate_(d, pattern) {
  return Utilities.formatDate(d, TZ, pattern);
}
function isoKyiv_(d) {
  return Utilities.formatDate(d, TZ, "yyyy-MM-dd'T'HH:mm:ssXXX");
}

/** Частини дати за київським часом: dow 1=Пн..7=Нд, min — хвилини від півночі. */
function kyivParts_(d) {
  const p = Utilities.formatDate(d, TZ, 'u H m s yyyy-MM-dd').split(' ');
  return { dow: Number(p[0]), min: Number(p[1]) * 60 + Number(p[2]), sec: Number(p[3]), ymd: p[4] };
}

function hhmmToMin_(s) {
  if (s instanceof Date) return s.getHours() * 60 + s.getMinutes();
  const m = String(s || '')
    .trim()
    .match(/^(\d{1,2})[:.](\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
function minToHhmm_(m) {
  return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2);
}

// ---- Журнал ----
/** Токени ботів (123456:AA…) — ніколи в «Журнал» чи лог виконання. */
function maskSecrets_(text) {
  return String(text || '').replace(/\d{5,}:[A-Za-z0-9_-]{25,}/g, '***:***');
}

function log_(level, event, details) {
  const text = maskPhones_(
    maskSecrets_(typeof details === 'string' ? details : JSON.stringify(details || '')),
  );
  console.log('[' + level + '] ' + event + ': ' + text);
  try {
    const sh = ss_().getSheetByName(SH.LOG);
    if (sh) sh.appendRow([new Date(), level, event, text.slice(0, 5000)]);
  } catch (e) {
    console.error('log_ failed: ' + e);
  }
}

/**
 * Кілька рядків у «Журнал» одним записом. appendRow на кожен рядок займає ~2,5 с (перерахунок таблиці):
 * 17 заявок з живого тесту 24.12 перенесення писало 60 с. Викликати під блокуванням документа.
 * start — рядок із logStart_(), узятий до інших записів: тут уже нічого не читаємо (читання після запису — перерахунок).
 */
function logRows_(rows, start) {
  if (!rows.length) return;
  rows.forEach(function (r) {
    console.log('[' + r[1] + '] ' + r[2] + ': ' + r[3]);
  });
  try {
    const sh = ss_().getSheetByName(SH.LOG);
    if (!sh || !start) return;
    sh.getRange(start, 1, rows.length, 4).setValues(
      rows.map(function (r) {
        return [r[0], r[1], r[2], String(r[3]).slice(0, 5000)];
      }),
    );
  } catch (e) {
    console.error('logRows_ failed: ' + e);
  }
}

/** Перший вільний рядок «Журналу» для n записів (0 — немає аркуша). Бракує рядків — додає із запасом. */
function logStart_(n) {
  try {
    const sh = ss_().getSheetByName(SH.LOG);
    if (!sh) return 0;
    const start = sh.getLastRow() + 1;
    // setValues за межею аркуша — помилка (appendRow додавав рядки сам)
    if (sh.getMaxRows() < start + n - 1)
      sh.insertRowsAfter(sh.getMaxRows(), start + n - 1 - sh.getMaxRows() + 100);
    return start;
  } catch (e) {
    console.error('logStart_ failed: ' + e);
    return 0;
  }
}

/** Видаляє з «Журналу» записи, старші за 90 днів. */
function cleanupLog_() {
  const sh = ss_().getSheetByName(SH.LOG);
  if (!sh || sh.getLastRow() < 2) return 0;
  const cutoff = Date.now() - 90 * 86400000;
  const dates = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  let n = 0;
  while (n < dates.length && dates[n][0] instanceof Date && dates[n][0].getTime() < cutoff) n++;
  if (n > 0) sh.deleteRows(2, n);
  return n;
}

function editorEmail_(e) {
  try {
    if (e && e.user && e.user.getEmail()) return e.user.getEmail();
  } catch (x) {
    /* ignore */
  }
  try {
    return Session.getActiveUser().getEmail() || 'невідомо';
  } catch (x) {
    return 'невідомо';
  }
}

function toast_(msg, title) {
  try {
    ss_().toast(msg, title || 'Ресурс Кабель', 8);
  } catch (e) {
    /* без UI */
  }
}
function alert_(msg) {
  try {
    SpreadsheetApp.getUi().alert(msg);
  } catch (e) {
    console.log(msg);
  }
}

// ---- Формули в правилах перевірки, умовному форматуванні й фільтрах ----
// Їх Google розбирає в локалі таблиці: в українській (як і в більшості європейських) аргументи
// розділяються «;», в англійській — «,». Те саме з setFormula(): у таблиці з українською локаллю
// формули з «,» дають #ERROR!. Тому всі формули в коді пишемо з «,» і пропускаємо через lf_().
let LOCALE_SEMICOLON_ = null;
function localeUsesSemicolon_() {
  if (LOCALE_SEMICOLON_ === null) {
    let loc = 'en_US';
    try {
      loc = String(ss_().getSpreadsheetLocale() || 'en_US');
    } catch (e) {
      /* без таблиці — як en_US */
    }
    // Мови, де десятковий розділювач — крапка, а отже аргументи формул — через кому.
    LOCALE_SEMICOLON_ = !/^(en|ja|zh|ko|th|he|iw|hi|ms|fil|tl|sw|ga|my|km|lo)(_|$)/i.test(loc);
  }
  return LOCALE_SEMICOLON_;
}
/** Формула з «,» → у формі для локалі таблиці (коми поза рядками в лапках стають «;»). */
function lf_(formula) {
  if (!localeUsesSemicolon_()) return formula;
  let out = '',
    inStr = false;
  for (let i = 0; i < formula.length; i++) {
    const ch = formula.charAt(i);
    if (ch === '"') inStr = !inStr;
    out += !inStr && ch === ',' ? ';' : ch;
  }
  return out;
}
/** lf_ для двовимірного масиву формул (setFormulas). */
function lfAll_(rows) {
  return rows.map(function (r) {
    return r.map(lf_);
  });
}
