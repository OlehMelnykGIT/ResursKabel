/**
 * Тести apps-script/*.gs у Node з моками Google (tests/apps-script/gas-mock.mjs). Запуск: `npm run test:gas`.
 * Перевіряють логіку й контракт API; справжній запуск у Google — runTests() на тестовій копії таблиці (ENV=test).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeEnv, GS_FILES, allGsFiles, parseCsv } from './gas-mock.mjs';

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const KEY = 'test-form-key-123456789';
const SMOKE_KEY = 'smoke-key-0123456789abcdef';
const CSV = readFileSync(new URL('../../apps-script/prices-initial.csv', import.meta.url), 'utf8');

/** Telegram «живий» (через UrlFetchApp), можна вимкнути. */
function env({ tgDown = false, props = {} } = {}) {
  const state = { tgDown, msgId: 500 };
  const e = makeEnv({
    props: {
      ENV: 'prod',
      FORM_KEY: KEY,
      TG_TOKEN: 'TOKEN',
      TG_CHAT_ID: '-100',
      TG_BUTTONS: 'true',
      SMOKE_KEY,
      ...props,
    },
    fetchHandler: (url) => {
      if (url.includes('api.telegram.org')) {
        if (state.tgDown) return { code: 502, body: 'Bad Gateway' };
        return { code: 200, body: JSON.stringify({ ok: true, result: { message_id: ++state.msgId } }) };
      }
      return { code: 200, body: '{}' };
    },
  });
  e.state = state;
  e.gs.setup();
  setSchedule(e, WEEKDAYS);
  return e;
}
/** Пн…Нд. Пн–Пт 08–18 — графік більшості тестів: у ньому є вихідні. Бойовий — DAILY. */
const WEEKDAYS = [...Array(5).fill(['08:00', '18:00']), ['', ''], ['', '']];
const DAILY = Array(7).fill(['08:00', '20:00']);
function setSchedule(e, days) {
  e.sheets.get('Налаштування').getRange('B3:C9').setValues(days);
  e.cache.delete('cfg');
}
const tg = (e, method) => e.fetches.filter((f) => f.url.endsWith('/' + method));
const tgBody = (f) => (typeof f.opts.payload === 'string' ? JSON.parse(f.opts.payload) : f.opts.payload);

function lead(over = {}) {
  return {
    action: 'lead',
    key: KEY,
    hp: '',
    lang: 'uk',
    page: '/service/pryiom-kabeliu',
    referrer: 'https://www.google.com/',
    utm: { source: 'google', medium: 'cpc', campaign: 'kabel', term: '', content: '' },
    type: 'person',
    name: 'Олег <b>',
    phone: '+380989898949',
    company: '',
    city: 'Миколаїв',
    group: 'pryiom-kabeliu',
    weight: '300',
    pickup: true,
    product: '',
    comment: 'мідь & латунь',
    photos: [],
    turnstile: '',
    ...(over.smoke ? { smokeKey: SMOKE_KEY } : {}),
    ...over,
  };
}
/** Сирий POST: заявка лише у «Вхідних». */
const postRaw = (e, body) =>
  JSON.parse(e.gs.doPost({ postData: { contents: JSON.stringify(body) } }).content);
/** POST і перенесення «Вхідних» (як тригер щохвилини) — для тестів, що перевіряють «Заявки». */
const post = (e, body) => {
  const r = postRaw(e, body);
  e.gs.syncInbox_({ force: true });
  return r;
};
const get = (e, action) => JSON.parse(e.gs.doGet({ parameter: { action } }).content);
/** Перенести заявки з «Вхідних» (як тригер щохвилини). */
const sync = (e) => e.gs.syncInbox_({ force: true });
/** Рядок аркуша як об'єкт; перед читанням «Заявок»/«Обладнання» переносить «Вхідні». */
const row = (e, sheet, r) => {
  if (sheet === 'Заявки' || sheet === 'Обладнання') sync(e);
  const sh = e.sheets.get(sheet);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const vals = sh.getRange(r, 1, 1, head.length).getValues()[0];
  return Object.fromEntries(head.map((h, i) => [h, vals[i]]));
};

test('у GS_FILES перелічено всі .gs файли', () => {
  assert.deepEqual([...GS_FILES].sort(), allGsFiles());
});

test('файли завантажуються в будь-якому порядку (Apps Script — за абеткою)', () => {
  for (const order of ['alpha', 'reverse']) {
    const e = makeEnv({ order, props: { ENV: 'prod', FORM_KEY: KEY } });
    e.gs.setup();
    assert.ok(e.sheets.has('Довідники'), order);
  }
});

test('формули правил під локаль таблиці: uk_UA → «;», en_US → «,» (коми в лапках не чіпаємо)', () => {
  const f = '=OR(B3="",REGEXMATCH(TO_TEXT(B3),"^a,b$"))';
  assert.equal(makeEnv({ locale: 'uk_UA' }).gs.lf_(f), '=OR(B3="";REGEXMATCH(TO_TEXT(B3);"^a,b$"))');
  assert.equal(makeEnv({ locale: 'en_US' }).gs.lf_(f), f);
  const e = makeEnv({ locale: 'uk_UA', props: { ENV: 'prod', FORM_KEY: KEY } });
  e.gs.setup();
  assert.ok(e.sheets.has('Дашборд'));
  // формули, які пише скрипт, — теж через «;» (інакше #ERROR! в українській локалі)
  const open = e.sheets.get('Налаштування').getRange('B11').getFormula();
  assert.match(open, /^=IFERROR\(LET\(d;WEEKDAY\(NOW\(\);2\);/);
  const dash = e.sheets.get('Дашборд').getRange('B6').getFormula();
  assert.ok(dash.includes(';') && !/,(?=(?:[^"]*"[^"]*")*[^"]*$)/.test(dash), dash);
  const r = e.gs.handleLead_({ action: 'lead', key: KEY, phone: '0501112233', photos: [] });
  assert.equal(r.ok, true);
  assert.match(
    e.sheets.get('Заявки').getRange(1, 17).getFormula(),
    /^=ARRAYFORMULA\(IF\(ROW\(B:B\)=1;"Час відповіді, хв";/,
  );
});

test('setup(): аркуші, заголовки «Заявок» A–Z у порядку ТЗ; повторний запуск нічого не ламає', () => {
  const e = env();
  for (const n of [
    'Заявки',
    'Обладнання',
    'Прайс',
    'Історія цін',
    'Довідники',
    'Дашборд',
    'Журнал',
    'Налаштування',
  ])
    assert.ok(e.sheets.has(n), n);
  const head = e.sheets.get('Заявки').getRange(1, 1, 1, 26).getValues()[0];
  assert.deepEqual(head.slice(0, 4), ['№', 'Створено', 'Джерело', 'UTM']);
  assert.equal(head[13], 'Статус');
  assert.match(
    e.sheets.get('Заявки').getRange(1, 17).getFormula(),
    /^=ARRAYFORMULA\(.*P:P-B:B/,
    'Час відповіді — формула в заголовку',
  );
  assert.equal(head[24], 'Змінено');
  e.gs.handleLead_(lead());
  e.sheets
    .get('Довідники')
    .getRange(2, 6, 1, 3)
    .setValues([['Олег', 'oleg@example.com', '111']]);
  const snap = [...e.sheets]
    .map(([n, s]) => n + ':' + s.getLastRow())
    .filter((x) => !/^(Журнал|Дашборд)/.test(x));
  e.gs.setup();
  e.gs.setup();
  assert.deepEqual(
    [...e.sheets].map(([n, s]) => n + ':' + s.getLastRow()).filter((x) => !/^(Журнал|Дашборд)/.test(x)),
    snap,
  );
  assert.equal(e.sheets.get('Довідники').getRange(2, 6).getValue(), 'Олег', 'менеджер не перезаписаний');
  assert.equal(e.sheets.get('Довідники').getRange(2, 1).getValue(), 'pryiom-kabeliu');
});

test('POST lead: рядок 2, номер, UTM, група, фото на Drive, Telegram з екрануванням і альбомом', () => {
  const e = env();
  const r = post(
    e,
    lead({
      photos: [
        { name: '1.png', mime: 'image/png', data: PNG },
        { name: '2.png', mime: 'image/png', data: 'data:image/png;base64,' + PNG },
      ],
    }),
  );
  assert.equal(r.ok, true);
  assert.match(r.id, /^RK-\d{4}-0001$/);
  const r2 = post(e, lead({ phone: '0671234567' }));
  assert.match(r2.id, /^RK-\d{4}-0002$/);
  // дописується знизу (нові зверху показує фільтр «Нові зверху»)
  assert.equal(row(e, 'Заявки', 3)['№'], r2.id);
  const l = row(e, 'Заявки', 2);
  assert.equal(l['№'], r.id);
  assert.equal(l['Джерело'], 'Форма сайту');
  assert.equal(l['UTM'], 'google / cpc / kabel');
  assert.equal(l['Тип'], 'Фізособа');
  assert.equal(l['Телефон'], '+380989898949');
  assert.equal(l['Що здає'], 'Прийом кабелю');
  assert.equal(l['Орієнтовна вага, кг'], 300);
  assert.equal(l['Потрібен вивіз'], true);
  assert.equal(l['Статус'], 'Нова');
  assert.equal(l['Сторінка / мова'], '/service/pryiom-kabeliu · uk · ref: google.com');
  assert.match(
    e.sheets.get('Заявки').getRange(2, 13).getFormula(),
    /^=HYPERLINK\("https:\/\/drive\.google\.com\/drive\/folders\/F\d+","📁 2 фото"\)$/,
  );
  assert.equal(
    e.sheets.get('Заявки').getRange(2, 17).getFormula(),
    '',
    'у рядках формули немає — вона в заголовку',
  );
  assert.equal(e.files.length, 2);
  const msg = tgBody(tg(e, 'sendMessage')[0]);
  assert.equal(msg.parse_mode, 'HTML');
  assert.match(msg.text, /Нова заявка RK-\d{4}-0001<\/b> · Прийом кабелю/);
  assert.match(msg.text, /📞 \+380 98 989 89 49 · Олег &lt;b&gt; \(фізособа\)/);
  assert.match(msg.text, /💬 мідь &amp; латунь/);
  assert.match(msg.text, /UTM: google \/ cpc/);
  assert.deepEqual(
    msg.reply_markup.inline_keyboard[0].map((b) => b.callback_data),
    [`take:${r.id}`, `spam:${r.id}`],
  );
  assert.match(
    msg.reply_markup.inline_keyboard[1][0].url,
    /docs\.google\.com\/spreadsheets\/.*#gid=\d+$/,
    'пряме посилання на аркуш',
  );
  const album = tg(e, 'sendMediaGroup')[0];
  assert.ok(album, 'альбом фото');
  assert.equal(JSON.parse(album.opts.payload.media).length, 2);
});

test('POST lead: перевірки key / honeypot / phone / files / rate', () => {
  const e = env();
  assert.deepEqual(post(e, lead({ key: 'wrong' })), { ok: false, error: 'key' });
  const before = e.sheets.get('Заявки').getLastRow();
  assert.equal(post(e, lead({ hp: 'http://spam' })).ok, true);
  assert.equal(e.sheets.get('Заявки').getLastRow(), before, 'honeypot нічого не пише');
  assert.equal(tg(e, 'sendMessage').length, 0);
  assert.deepEqual(post(e, lead({ phone: '12345' })), { ok: false, error: 'phone' });
  assert.deepEqual(post(e, lead({ phone: '+48 501 234 567' })), { ok: false, error: 'phone' });
  assert.equal(post(e, lead({ phone: '+38 (050) 111 22 33' })).ok, true, 'маска з сайту');
  assert.equal(post(e, lead({ photos: [{ name: 'a.gif', mime: 'image/gif', data: PNG }] })).error, 'files');
  assert.equal(
    post(
      e,
      lead({ photos: Array.from({ length: 6 }, () => ({ name: 'a.png', mime: 'image/png', data: PNG })) }),
    ).error,
    'files',
  );
  assert.equal(
    post(
      e,
      lead({ photos: [{ name: 'big.jpg', mime: 'image/jpeg', data: 'A'.repeat(8 * 1024 * 1024 + 4) }] }),
    ).error,
    'files',
  );
  assert.equal(
    post(e, lead({ photos: [{ name: 'x.heic', mime: 'image/heic', data: PNG }] })).ok,
    true,
    'heic приймається',
  );
  for (let i = 0; i < 3; i++) assert.equal(post(e, lead({ phone: '0661112233' })).ok, true);
  assert.deepEqual(post(e, lead({ phone: '+380661112233' })), { ok: false, error: 'rate' });
  assert.deepEqual(JSON.parse(e.gs.doPost({ postData: { contents: '{bad json' } }).content), {
    ok: false,
    error: 'server',
  });
});

test('Telegram недоступний: ok:true, помилка в «Журнал», повтор із черги', () => {
  const e = env({ tgDown: true });
  const r = post(e, lead());
  assert.equal(r.ok, true);
  assert.ok(JSON.parse(e.propStore.get('TG_QUEUE')).some((x) => x.id === r.id));
  const log = e.sheets
    .get('Журнал')
    .getDataRange()
    .getValues()
    .map((x) => x.join(' '))
    .join('\n');
  assert.match(log, /ERROR Telegram/);
  assert.doesNotMatch(log, /\+380989898949/, 'телефон у журналі маскований');
  assert.match(log, /\+38098\*\*\*8949/);
  e.state.tgDown = false;
  e.gs.retryTelegramQueue_();
  assert.deepEqual(JSON.parse(e.propStore.get('TG_QUEUE')), []);
  assert.equal(tg(e, 'sendMessage').length >= 1, true);
});

test('обладнання: product або група obladnannya → «Обладнання», номер EQ-', () => {
  const e = env();
  const r = post(e, lead({ product: 'Гранулятор VC-100', group: '' }));
  assert.match(r.id, /^EQ-\d{4}-0001$/);
  const l = row(e, 'Обладнання', 2);
  assert.equal(l['Модель'], 'Гранулятор VC-100');
  assert.equal(l['Статус'], 'Нова');
  assert.equal(l['Що здає'], 'Обладнання для переробки');
  assert.match(post(e, lead({ group: 'obladnannya' })).id, /^EQ-/);
  assert.equal(e.sheets.get('Заявки').getLastRow(), 1, 'у «Заявки» нічого не потрапило');
});

test('форма без JavaScript: плоскі поля → заявка, HTML-відповідь', () => {
  const e = env();
  const out = e.gs.doPost({
    postData: { contents: 'phone=...', type: 'application/x-www-form-urlencoded' },
    parameters: {
      key: [KEY],
      phone: ['+38 (050) 111 22 33'],
      city: ['', 'Київ'],
      clientType: ['company'],
      company: ['ТОВ'],
      pickup: ['yes'],
      group: ['pryiom-transformatoriv'],
      lang: ['ru'],
      website: [''],
    },
  });
  assert.match(out.html, /Заявка отправлена/);
  const l = row(e, 'Заявки', 2);
  assert.equal(l['Місто / звідки забрати'], 'Київ');
  assert.equal(l['Тип'], 'Компанія');
  assert.equal(l['Що здає'], 'Прийом трансформаторів');
});

test('кнопки: «Беру» → відповідальний, час, статус, редагування; «Вже взяв»; «Спам»; дедуплікація', () => {
  const e = env();
  e.sheets
    .get('Довідники')
    .getRange(2, 6, 1, 3)
    .setValues([['Олег', 'oleg@example.com', '111']]);
  const a = post(e, lead()).id;
  const b = post(e, lead({ phone: '0501112233' })).id;
  const cq = (id, user, name, data) => ({
    update_id: id,
    callback_query: {
      id: 'q' + id,
      from: { id: user, first_name: name },
      data,
      message: { chat: { id: -100 }, message_id: 7 },
    },
  });
  assert.equal(e.gs.processUpdate_(cq(10, 111, 'Oleh', 'take:' + a)), 'taken');
  const loc = e.gs.locateLead_(a);
  const l = row(e, 'Заявки', loc.row);
  assert.equal(l['Відповідальний'], 'Олег', "ім'я з «Довідників» за Telegram id");
  assert.equal(l['Статус'], "Зв'язались");
  assert.ok(l['Взято в роботу'] instanceof Date);
  const edit = tgBody(tg(e, 'editMessageText')[0]);
  assert.match(edit.text, /✅ Взяв Олег о \d{2}:\d{2} \(за \d+ хв\)$/);
  assert.equal(edit.reply_markup.inline_keyboard.length, 1, 'після «Беру» лишається лише «Відкрити»');
  assert.equal(e.gs.processUpdate_(cq(10, 111, 'Oleh', 'take:' + a)), 'duplicate');
  assert.equal(e.gs.processUpdate_(cq(30, 222, 'Ira', 'take:' + a)), 'not-manager', 'не з «Довідників»');
  e.sheets
    .get('Довідники')
    .getRange(3, 6, 1, 3)
    .setValues([['Ірина', 'ira@example.com', '222']]);
  assert.equal(e.gs.processUpdate_(cq(31, 222, 'Ira', 'take:' + a)), 'already');
  const ans = tg(e, 'answerCallbackQuery').map(tgBody).at(-1);
  assert.equal(ans.text, 'Вже взяв Олег');
  assert.equal(e.gs.processUpdate_(cq(32, 222, 'Ira', 'spam:' + b)), 'spam');
  assert.equal(row(e, 'Заявки', e.gs.locateLead_(b).row)['Статус'], 'Спам');
  assert.equal(e.gs.processUpdate_(cq(29, 222, 'Ira', 'spam:' + a)), 'duplicate', 'update_id < offset');
  assert.equal(
    e.gs.processUpdate_({
      update_id: 40,
      callback_query: {
        id: 'x',
        from: { id: 111 },
        data: 'spam:' + a,
        message: { chat: { id: -999 }, message_id: 1 },
      },
    }),
    'foreign-chat',
    'переслане в інший чат',
  );
  assert.equal(e.gs.processUpdate_(cq(41, 222, 'Ira', 'drop table')), 'bad-data');
});

test('кнопки: застаріле натискання (answerCallbackQuery «too old») не зупиняє «Беру»; «Вже взяв» — повідомленням', () => {
  const e = makeEnv({
    props: { ENV: 'prod', FORM_KEY: KEY, TG_TOKEN: 'T', TG_CHAT_ID: '-100', TG_BUTTONS: 'true' },
    fetchHandler: (url) =>
      url.endsWith('/answerCallbackQuery')
        ? {
            code: 400,
            body: '{"ok":false,"description":"Bad Request: query is too old and response timeout expired or query ID is invalid"}',
          }
        : { code: 200, body: '{"ok":true,"result":{"message_id":9}}' },
  });
  e.gs.setup();
  const a = post(e, lead()).id;
  const cq = (id, user, name) => ({
    update_id: id,
    callback_query: {
      id: 'q' + id,
      from: { id: user, first_name: name },
      data: 'take:' + a,
      message: { chat: { id: -100 }, message_id: 7 },
    },
  });
  assert.equal(e.gs.processUpdate_(cq(20, 1, 'Oleh')), 'taken');
  assert.equal(row(e, 'Заявки', e.gs.locateLead_(a).row)['Відповідальний'], 'Oleh');
  assert.ok(
    e.fetches.some((f) => f.url.endsWith('/editMessageText')),
    'повідомлення відредаговано',
  );
  assert.equal(e.gs.processUpdate_(cq(21, 2, 'Ira')), 'already');
  const reply = e.fetches
    .filter((f) => f.url.endsWith('/sendMessage'))
    .map((f) => JSON.parse(f.opts.payload))
    .at(-1);
  assert.equal(reply.reply_to_message_id, 7);
  assert.match(reply.text, /Вже взяв Oleh/);
});

test('onEdit: «Змінено», «Взято в роботу» при першій зміні статусу, «Дата оплати», примітки', () => {
  const e = env();
  post(e, lead());
  const sh = e.sheets.get('Заявки');
  const edit = (col, value) => {
    sh.getRange(2, col).setValue(value);
    e.gs.onEditInstalled({ range: sh.getRange(2, col), user: { getEmail: () => 'oleg@example.com' } });
  };
  edit(14, 'Відмова');
  assert.ok(sh.getRange(2, 16).getValue() instanceof Date, 'Взято в роботу');
  assert.ok(sh.getRange(2, 25).getValue() instanceof Date, 'Змінено');
  assert.equal(sh.getRange(2, 21).getNote(), 'Вкажіть причину');
  edit(21, 'Дорого');
  assert.equal(sh.getRange(2, 21).getNote(), '');
  edit(18, 20);
  edit(19, 150);
  assert.equal(sh.getRange(2, 20).getNote(), 'Підказка: ціна × вага = 3 000 ₴');
  edit(14, 'Оплачено');
  assert.ok(sh.getRange(2, 26).getValue() instanceof Date, 'Дата оплати');
  assert.match(sh.getRange(2, 20).getNote(), /^Вкажіть суму угоди/);
  edit(20, 3000);
  assert.equal(sh.getRange(2, 20).getNote(), '');
});

test('прайс: імпорт prices-initial.csv — усі позиції валідні, 5 груп, «Посріблені проводи» з «Договірна»', () => {
  const table = parseCsv(CSV);
  assert.equal(table.length - 1, 71);
  assert.equal(new Set(table.slice(1).map((r) => r[1])).size, 5);
  const e = env();
  const res = e.gs.importPriceTable_(table);
  assert.equal(res.added, 71);
  const p = get(e, 'prices');
  assert.equal(p.ok, true);
  assert.equal(p.items.length, 71, 'жодна позиція не відсіяна перевіркою');
  const silver = p.items.find((i) => i.name.uk === 'Посріблені проводи');
  assert.deepEqual([silver.group, silver.price, silver.note.uk], ['pryiom-kabeliu', null, 'Договірна']);
  const c1 = p.items.find((i) => i.id === 'cable-01');
  assert.deepEqual(
    { ...c1 },
    {
      id: 'cable-01',
      group: 'pryiom-kabeliu',
      name: { uk: 'Мідний кабель в ізоляції', ru: 'Медный кабель' },
      price: null,
      priceFrom: 80,
      priceTo: 200,
      note: { uk: '', ru: '' },
      sort: 1,
      home: true,
      card: true,
    },
  );
  assert.match(p.updatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+0[23]:00$/);
  assert.deepEqual(p.groups[0], {
    slug: 'pryiom-kabeliu',
    name: { uk: 'Прийом кабелю', ru: 'Прием кабеля' },
    sort: 1,
  });
  // повторний імпорт не дублює
  assert.equal(e.gs.importPriceTable_(table).added, 0);
});

test('прайс: кеш 5 хв, скидання при зміні, «Історія цін», «Ціни оновлено», невалідні рядки не йдуть на сайт', () => {
  const e = env();
  e.gs.importPriceTable_(parseCsv(CSV));
  const sh = e.sheets.get('Прайс');
  assert.equal(e.gs.getPrices_().cached, true, 'кеш прогріто одразу після імпорту');
  // ціна змінилась
  sh.getRange(3, 2).setValue(85); // cable-01 «Від»
  e.gs.onEditInstalled({ range: sh.getRange(3, 2), user: { getEmail: () => 'owner@example.com' } });
  const fresh = e.gs.getPrices_();
  assert.equal(fresh.cached, true, 'кеш перебудовано одразу');
  assert.equal(fresh.payload.items.find((i) => i.id === 'cable-01').priceFrom, 85, 'у кеші вже нова ціна');
  const hist = e.sheets.get('Історія цін').getRange(2, 1, 1, 7).getValues()[0];
  assert.deepEqual(hist.slice(1), [
    'owner@example.com',
    'cable-01',
    'Мідний кабель в ізоляції',
    'Від',
    '80',
    '85',
  ]);
  assert.match(sh.getRange('A1').getValue(), /^Ціни оновлено: \d{2}\.\d{2}\.\d{4} \d{2}:\d{2}$/);
  assert.equal(e.propStore.get('DEPLOY_PENDING'), '1');
  // зміна порядку — без запису в історію
  const histRows = e.sheets.get('Історія цін').getLastRow();
  sh.getRange(3, 11).setValue(50);
  e.gs.onEditInstalled({ range: sh.getRange(3, 11) });
  assert.equal(e.sheets.get('Історія цін').getLastRow(), histRows);
  // невалідний рядок: Від > До
  sh.getRange(4, 1, 1, 3).setValues([['', 300, 100]]);
  e.gs.onEditInstalled({ range: sh.getRange(4, 2) });
  const ids = get(e, 'prices').items.map((i) => i.id);
  assert.ok(!ids.includes('cable-02'));
  assert.equal(ids.length, 70);
  assert.match(
    e.sheets
      .get('Журнал')
      .getDataRange()
      .getValues()
      .map((r) => r.join(' '))
      .join('\n'),
    /WARN Прайс.*cable-02.*«Від» більше за «До»/s,
  );
  // нова позиція отримує ID p-0001; ID не змінюється при перейменуванні
  const r = sh.getLastRow() + 1;
  sh.getRange(r, 1, 1, 6).setValues([[42, '', '', 'Нова позиція', 'Прийом кабелю', true]]);
  e.gs.onEditInstalled({ range: sh.getRange(r, 4) });
  assert.equal(sh.getRange(r, 12).getValue(), 'p-0001');
  sh.getRange(r, 4).setValue('Нова позиція (перейменовано)');
  e.gs.onEditInstalled({ range: sh.getRange(r, 4) });
  assert.equal(sh.getRange(r, 12).getValue(), 'p-0001');
});

test('перезбірка сайту: не частіше раз на 15 хв, один виклик на серію правок', () => {
  const e = env({ props: { VERCEL_DEPLOY_HOOK: 'https://api.vercel.com/v1/integrations/deploy/x' } });
  const hook = () => e.fetches.filter((f) => f.url.includes('api.vercel.com')).length;
  e.gs.markDeployPending_();
  e.gs.maybeDeploy_();
  assert.equal(hook(), 0, 'чекаємо 2 хв після останньої правки');
  e.propStore.set('PRICE_EDIT_AT', String(Date.now() - 3 * 60000));
  e.gs.maybeDeploy_();
  e.gs.maybeDeploy_();
  assert.equal(hook(), 1);
  e.gs.markDeployPending_();
  e.propStore.set('PRICE_EDIT_AT', String(Date.now() - 3 * 60000));
  e.gs.maybeDeploy_();
  assert.equal(hook(), 1, '15 хв ще не минуло');
});

test('GET status за графіком; невідома дія', () => {
  const e = env();
  const s = get(e, 'status');
  assert.deepEqual(Object.keys(s).sort(), ['nextOpen', 'ok', 'open', 'schedule', 'tz']);
  assert.deepEqual(s.schedule, [...Array(5).fill({ from: '08:00', to: '18:00' }), null, null]);
  assert.equal(s.tz, 'Europe/Kyiv');
  const sched = e.gs.getSchedule_();
  // середа 09:00 Київ — відкрито; субота — наступне відкриття 08:00
  assert.equal(e.gs.isOpenAt_(new Date('2026-12-16T09:00:00+02:00'), sched), true);
  assert.equal(e.gs.isOpenAt_(new Date('2026-12-19T12:00:00+02:00'), sched), false);
  assert.equal(e.gs.nextOpen_(new Date('2026-12-19T12:00:00+02:00'), sched), '08:00');
  assert.equal(
    e.gs.workingMinutesBetween_(
      new Date('2026-12-18T17:50:00+02:00'),
      new Date('2026-12-21T08:20:00+02:00'),
      sched,
    ),
    30,
  );
  assert.deepEqual(get(e, 'nope'), { ok: false, error: 'action' });
});

test('ранкове зведення: нові без відповідального, прострочені, вчорашні угоди', () => {
  const e = env();
  const a = post(e, lead()).id;
  post(e, lead({ phone: '0501112233' }));
  const sh = e.sheets.get('Заявки');
  const rowA = e.gs.locateLead_(a).row;
  const y = new Date(Date.now() - 86400000);
  sh.getRange(rowA, 14).setValue('Оплачено');
  sh.getRange(rowA, 19).setValue(1500);
  sh.getRange(rowA, 20).setValue(45000);
  sh.getRange(rowA, 26).setValue(y);
  const text = e.gs.buildMorningSummary_(new Date());
  assert.match(text, /Нові без відповідального: <b>1<\/b>/);
  assert.match(text, /Учора угод: <b>1<\/b> · 1,50 т · 45 000 ₴/);
});

// ---------- Правки після рев'ю ----------

test('B1: значення від клієнта не стають формулами (=, +, -, @), у Telegram — без апострофа', () => {
  const e = env();
  const r = post(
    e,
    lead({
      name: '=1+1',
      comment: '=HYPERLINK("https://example.com";"натисни")',
      company: '+2+3',
      city: '@SUM(1;2)',
      type: 'company',
      product: '',
    }),
  );
  assert.equal(r.ok, true);
  const l = row(e, 'Заявки', 2);
  assert.equal(l["Ім'я"], "'=1+1");
  assert.equal(l['Коментар'], '\'=HYPERLINK("https://example.com";"натисни")');
  assert.equal(l['Компанія'], "'+2+3");
  assert.equal(l['Місто / звідки забрати'], "'@SUM(1;2)");
  assert.equal(l['Телефон'], '+380989898949');
  const msg = tgBody(tg(e, 'sendMessage').at(-1));
  assert.match(msg.text, /· =1\+1 \(компанія\)/);
  assert.equal(e.gs.cellText_('-5'), "'-5");
  assert.equal(e.gs.cellText_('Олег'), 'Олег');
});

test('ідемпотентність: той самий submissionId → та сама відповідь, один рядок', () => {
  const e = env();
  const a = post(e, lead({ submissionId: 'form-1234-abcd' }));
  const rows = e.sheets.get('Заявки').getLastRow();
  const b = post(e, lead({ submissionId: 'form-1234-abcd' }));
  assert.deepEqual(b, a);
  assert.equal(e.sheets.get('Заявки').getLastRow(), rows, 'дубля немає');
  assert.notEqual(post(e, lead({ submissionId: 'form-5678-efgh', phone: '0671112233' })).id, a.id);
});

test('B2: загальний ліміт 15 заявок за 10 хв на всі телефони + одне попередження в групу', () => {
  const e = env();
  for (let i = 0; i < 15; i++)
    assert.equal(post(e, lead({ phone: '06700000' + String(i).padStart(2, '0') })).ok, true, 'заявка ' + i);
  assert.deepEqual(post(e, lead({ phone: '0679999999' })), { ok: false, error: 'rate' });
  assert.deepEqual(post(e, lead({ phone: '0679999998' })), { ok: false, error: 'rate' });
  const alerts = tg(e, 'sendMessage')
    .map(tgBody)
    .filter((m) => /Підозра на спам/.test(m.text));
  assert.equal(alerts.length, 1, 'попередження одне');
});

test('фото: тип за вмістом файлу — довільні байти з mime heic відхиляються', () => {
  const e = env();
  const junk = Buffer.from('це не картинка, просто текст').toString('base64');
  assert.equal(
    post(e, lead({ photos: [{ name: 'x.heic', mime: 'image/heic', data: junk }] })).error,
    'files',
  );
  const heic = Buffer.concat([
    Buffer.from([0, 0, 0, 24]),
    Buffer.from('ftypheic'),
    Buffer.alloc(16),
  ]).toString('base64');
  assert.equal(
    post(e, lead({ photos: [{ name: 'x.heic', mime: 'image/heic', data: heic }] })).ok,
    true,
    'справжній HEIC',
  );
  const r = post(
    e,
    lead({ phone: '0661234567', photos: [{ name: 'a.heic', mime: 'image/heic', data: PNG }] }),
  );
  assert.equal(r.ok, true);
  assert.equal(e.files.at(-1).mime, 'image/png', 'збережено за справжнім типом');
});

test('Telegram: повідомлення пройшло, альбом ні → у черзі лише фото, повтор не дублює заявку', () => {
  const e = env();
  e.state.failAlbum = true;
  const orig = e.ctx.UrlFetchApp.fetch;
  e.ctx.UrlFetchApp.fetch = (url, opts) =>
    url.endsWith('/sendMediaGroup') && e.state.failAlbum
      ? { getResponseCode: () => 502, getContentText: () => 'Bad Gateway' }
      : orig(url, opts);
  const r = post(
    e,
    lead({
      photos: [
        { name: '1.png', mime: 'image/png', data: PNG },
        { name: '2.png', mime: 'image/png', data: PNG },
      ],
    }),
  );
  assert.equal(r.ok, true);
  const q = JSON.parse(e.propStore.get('TG_QUEUE'));
  assert.equal(q.length, 1);
  assert.equal(q[0].need, 'photos');
  assert.ok(q[0].msgId);
  const before = tg(e, 'sendMessage').length;
  e.state.failAlbum = false;
  e.gs.retryTelegramQueue_();
  assert.equal(tg(e, 'sendMessage').length, before, 'заявка вдруге не надіслана');
  assert.equal(
    JSON.parse(tgBody(e.fetches.filter((f) => f.url.endsWith('/sendMediaGroup')).at(-1)).media).length,
    2,
  );
  assert.deepEqual(JSON.parse(e.propStore.get('TG_QUEUE')), []);
});

test('прайс: зміну без onEdit (з телефона) помічає tick; дата оновлення ніколи не «зараз»', () => {
  const e = env();
  e.gs.importPriceTable_(parseCsv(CSV));
  const sh = e.sheets.get('Прайс');
  assert.equal(e.gs.checkPricesChanged_(), false);
  sh.getRange(3, 2).setValue(90); // без onEdit
  assert.equal(e.gs.checkPricesChanged_(), true);
  const hs = e.sheets.get('Історія цін');
  assert.deepEqual(hs.getRange(hs.getLastRow(), 3, 1, 5).getValues()[0], [
    'cable-01',
    'Мідний кабель в ізоляції',
    'Від',
    '80',
    '90',
  ]);
  assert.equal(e.gs.getPrices_().payload.items[0].priceFrom, 90);
  // без дати й без історії — 2000-01-01, а не «зараз»
  const e2 = env();
  e2.propStore.delete('PRICES_UPDATED_AT');
  assert.match(e2.gs.buildPricesPayload_().updatedAt, /^2000-01-01T/);
});

test('«Нові заявки зверху» вимкнено → заявка дописується знизу', () => {
  const e = env();
  const a = post(e, lead()).id;
  e.gs.setSetting_('Нові заявки зверху', false);
  const b = post(e, lead({ phone: '0501231234' })).id;
  assert.equal(row(e, 'Заявки', 2)['№'], a);
  assert.equal(row(e, 'Заявки', 3)['№'], b);
});

test("web app: запам'ятовує адресу /exec", () => {
  const e = env();
  get(e, 'status');
  assert.equal(e.propStore.get('WEB_APP_URL'), 'https://script.google.com/macros/s/X/exec');
});

test('smoke: true → рядок «Спам» з [SMOKE], у Telegram «🧪 SMOKE» без кнопок; повтор — той самий id', () => {
  const e = env();
  const body = lead({ smoke: true, comment: 'перевірка', submissionId: 'smoke-1234-abcd' });
  const a = post(e, body);
  assert.equal(a.ok, true);
  const l = row(e, 'Заявки', 2);
  assert.equal(l['№'], a.id);
  assert.equal(l['Статус'], 'Спам');
  assert.match(String(l['Коментар']), /^\[SMOKE\] перевірка/);
  const msg = tgBody(tg(e, 'sendMessage').at(-1));
  assert.match(msg.text, /^🧪 SMOKE/);
  assert.equal(msg.reply_markup, undefined, 'без кнопок');
  assert.deepEqual(post(e, body), a, 'повтор з тим самим submissionId');
  // Без правильного ключа smoke не допомагає
  assert.deepEqual(post(e, lead({ smoke: true, key: 'wrong' })), { ok: false, error: 'key' });
  // Звичайна заявка — як і була
  post(e, lead({ phone: '0671112233' }));
  assert.equal(row(e, 'Заявки', 3)['Статус'], 'Нова');
});

test('smoke у повторі з черги: «🧪 SMOKE» і без кнопок (ознака — [SMOKE] у коментарі)', () => {
  const e = env({ tgDown: true });
  const r = post(e, lead({ smoke: true }));
  assert.equal(r.ok, true);
  e.state.tgDown = false;
  e.gs.retryTelegramQueue_();
  const msg = tgBody(tg(e, 'sendMessage').at(-1));
  assert.match(msg.text, /^🧪 SMOKE/);
  assert.equal(msg.reply_markup, undefined);
});

test('заявка не записалась у чергу й після повтору → не губиться: Telegram «НЕ ЗАПИСАНО», клієнт отримує номер', () => {
  const e = env();
  const props = e.ctx.PropertiesService.getScriptProperties();
  let tries = 0;
  e.ctx.PropertiesService.getScriptProperties = () => ({
    ...props,
    setProperty: (k, v) => {
      if (k.startsWith('IN_')) {
        tries++;
        throw new Error('Service invoked too many times');
      }
      return props.setProperty(k, v);
    },
  });
  const r = postRaw(e, lead());
  assert.equal(r.ok, true);
  assert.match(r.id, /^RK-/);
  assert.equal(tries, 2, 'одна повторна спроба');
  assert.deepEqual(stashed(e), [], 'у черзі немає');
  const msg = tgBody(tg(e, 'sendMessage').at(-1));
  assert.match(msg.text, /НЕ ЗАПИСАНО В ТАБЛИЦЮ/);
  assert.match(msg.text, /098 989 89 49|0989898949|989/);
  assert.ok(!JSON.stringify(msg.reply_markup).includes('take:'), 'без «Беру»: рядка немає');
  assert.match(logText(e), /не записано в чергу/);
  // І черга, і Telegram недоступні — чесна помилка, щоб клієнт подзвонив
  e.state.tgDown = true;
  assert.deepEqual(postRaw(e, lead({ phone: '0671112233' })), { ok: false, error: 'server' });
});

test('дашборд: «Спам» (і smoke) не рахується у зверненнях, типах клієнтів, джерелах і групах', () => {
  const e = env();
  const d = e.sheets.get('Дашборд');
  for (const cell of ['B6', 'B8', 'B9', 'C6', 'C8', 'C9'])
    assert.match(d.getRange(cell).getFormula(), /"<>Спам"/, cell);
  for (const cell of ['E6', 'H6']) assert.match(d.getRange(cell).getFormula(), /<> 'Спам'/, cell);
  assert.match(d.getRange('B41').getFormula(), /"<>Спам"/, 'тижні за джерелами');
});

const year = (id) => id.split('-')[1];

test('номер: лічильник 15, а в аркуші вже RK-…-0030 → наступний 0031 (і для EQ)', () => {
  const e = env();
  const a = post(e, lead());
  const y = year(a.id);
  e.sheets.get('Заявки').getRange(2, 1).setValue(`RK-${y}-0030`);
  e.propStore.set(`SEQ_RK_${y}`, '15');
  e.cache.delete(`maxid_RK_${y}`); // аркуш читається раз на 10 хв — імітуємо, що вони минули
  assert.equal(post(e, lead({ phone: '0671112233' })).id, `RK-${y}-0031`);
  assert.equal(e.propStore.get(`SEQ_RK_${y}`), '31', 'лічильник наздогнав аркуш');
  // лічильник зник зовсім (властивості перезаписали)
  e.propStore.delete(`SEQ_RK_${y}`);
  assert.equal(post(e, lead({ phone: '0671112234' })).id, `RK-${y}-0032`);
  // обладнання — свій аркуш і свій лічильник
  const q = post(e, lead({ product: 'EN21', phone: '0671112235' }));
  e.sheets.get('Обладнання').getRange(2, 1).setValue(`EQ-${y}-0007`);
  e.propStore.set(`SEQ_EQ_${y}`, '1');
  e.cache.delete(`maxid_EQ_${y}`);
  assert.match(q.id, /^EQ-/);
  assert.equal(post(e, lead({ product: 'EN21', phone: '0671112236' })).id, `EQ-${y}-0008`);
});

test('дубль номера: «Беру» нічого не змінює, «Журнал» WARN, у групу — «Знайдено кілька заявок»', () => {
  const e = env();
  const a = post(e, lead()).id;
  const b = post(e, lead({ phone: '0501112233' })).id;
  const sh = e.sheets.get('Заявки');
  const rowB = e.gs.locateLead_(b).row;
  sh.getRange(rowB, 1).setValue(a); // тепер два рядки з номером a
  const before = [row(e, 'Заявки', 2), row(e, 'Заявки', 3)];
  const cq = {
    update_id: 77,
    callback_query: {
      id: 'q77',
      from: { id: 1, first_name: 'Oleh' },
      data: 'take:' + a,
      message: { chat: { id: -100 }, message_id: 9 },
    },
  };
  assert.equal(e.gs.processUpdate_(cq), 'dup-id');
  assert.deepEqual([row(e, 'Заявки', 2), row(e, 'Заявки', 3)], before, 'жоден рядок не змінено');
  const msg = tg(e, 'sendMessage').map(tgBody).at(-1);
  assert.match(msg.text, /Знайдено кілька заявок з номером/);
  const logs = e.sheets
    .get('Журнал')
    .getDataRange()
    .getValues()
    .map((r) => r.join(' '));
  assert.ok(
    logs.some((l) => /WARN Дубль номера/.test(l)),
    'WARN у «Журналі»',
  );
  // повтор Telegram для такого номера — пропускається
  e.propStore.set('TG_QUEUE', JSON.stringify([{ id: a, tries: 0, need: 'all' }]));
  const sent = tg(e, 'sendMessage').length;
  e.gs.retryTelegramQueue_();
  assert.equal(tg(e, 'sendMessage').length, sent, 'нічого не надіслано');
});

test('fixDuplicateIds: без apply нічого не змінює; з apply — старший рядок отримує новий номер і «(був …)»', () => {
  const e = env();
  const a = post(e, lead({ comment: '=1+1' })).id; // старший
  const b = post(e, lead({ phone: '0501112233' })).id; // новіший
  const sh = e.sheets.get('Заявки');
  const rowA = e.gs.locateLead_(a).row;
  const rowB = e.gs.locateLead_(b).row;
  // старший — на годину раніше
  sh.getRange(rowA, 2).setValue(new Date(Date.now() - 3600_000));
  sh.getRange(e.gs.locateLead_(b).row, 1).setValue(a);
  const snapshot = JSON.stringify(sh.getDataRange().getValues());

  const plan = e.gs.fixDuplicateIds();
  assert.equal(plan.apply, false);
  assert.equal(plan.changes.length, 1);
  assert.equal(plan.changes[0].row, rowA, 'перенумеровується старший');
  assert.equal(JSON.stringify(sh.getDataRange().getValues()), snapshot, 'без apply — без змін');

  const done = e.gs.fixDuplicateIds({ apply: true });
  const newId = done.changes[0].to;
  assert.match(newId, /^RK-\d{4}-0003$/);
  const r = row(e, 'Заявки', rowA);
  assert.equal(r['№'], newId);
  assert.match(String(r['Коментар']), /^\(був RK-\d{4}-0001\)\n'?=1\+1/);
  assert.equal(e.gs.locateLead_(a).row, rowB, 'номер лишився в новішого');
  assert.equal(e.gs.fixDuplicateIds().changes.length, 0, 'дублів більше немає');
});

/**
 * Справжня гонка в моку: інші запити «вклинюються» між читанням і записом кешу лімітів,
 * якщо в цей момент не тримається блокування (як паралельні виконання Apps Script).
 */
/** @param {RegExp} at — на читанні якого ключа кешу вклинюються інші запити */
function raceEnv(at) {
  const e = env();
  let held = 0;
  const pending = [];
  e.ctx.LockService.getScriptLock = () => ({
    waitLock() {
      if (held) throw new Error('у моку блокування не повинно перетинатися');
      held++;
    },
    tryLock: () => true,
    releaseLock() {
      held--;
    },
  });
  const orig = e.ctx.CacheService.getScriptCache();
  e.ctx.CacheService.getScriptCache = () => ({
    ...orig,
    get(k) {
      const v = orig.get(k);
      if (at.test(k) && !held) while (pending.length) pending.shift()();
      return v;
    },
  });
  e.race = (bodies) => {
    const out = [];
    const [first, ...rest] = bodies;
    rest.forEach((b) => pending.push(() => out.push(post(e, b))));
    out.unshift(post(e, first));
    while (pending.length) pending.shift()(); // ті, що чекали на блокування
    return out;
  };
  return e;
}

test('ліміт на телефон атомарний: 4 одночасні заявки з одного номера → 3 ok + 1 rate', () => {
  const e = raceEnv(/^rate_\d/);
  const res = e.race([1, 2, 3, 4].map((i) => lead({ submissionId: 'race-tel-000' + i })));
  assert.equal(res.filter((r) => r.ok).length, 3, JSON.stringify(res));
  assert.equal(res.filter((r) => r.error === 'rate').length, 1);
});

test('загальний ліміт атомарний: 16 одночасних з різних номерів → 15 ok + rate, одне «Підозра на спам»', () => {
  const e = raceEnv(/^rate_all$/);
  const res = e.race(
    Array.from({ length: 16 }, (_, i) =>
      lead({
        phone: '06700000' + String(i).padStart(2, '0'),
        submissionId: 'race-all-00' + String(i).padStart(2, '0'),
      }),
    ),
  );
  assert.equal(res.filter((r) => r.ok).length, 15, JSON.stringify(res.map((r) => r.error || 'ok')));
  assert.equal(res.filter((r) => r.error === 'rate').length, 1);
  const alerts = tg(e, 'sendMessage')
    .map(tgBody)
    .filter((m) => /Підозра на спам/.test(m.text));
  assert.equal(alerts.length, 1);
});

test('«Час відповіді» (Q): запис заявки стовпець не чіпає; setup() чистить Q2:Q (інакше #REF! у Q1)', () => {
  const e = env();
  const sh = e.sheets.get('Заявки');
  sh.getRange(5, 17).setFormula('=P5-B5'); // залишок старої версії
  post(e, lead());
  assert.equal(sh.cell(2, 17), undefined, 'у Q2 нічого не записано');
  assert.equal(sh.getRange(2, 1).getValue().slice(0, 3), 'RK-');
  assert.equal(row(e, 'Заявки', 2)['Коментар'], 'мідь & латунь', 'колонки після Q на місці');
  e.gs.setup();
  for (const r of [5, 6]) assert.equal(sh.getRange(r, 17).getFormula(), '', `Q${r}: старий залишок прибрано`);
  assert.match(sh.getRange(1, 17).getFormula(), /^=ARRAYFORMULA/);
});

test('setup(): перерахунок «при зміні та щохвилини» (RecalculationInterval.MINUTE), без WARN', () => {
  const e = env();
  assert.equal(e.ss.recalc, 'MINUTE');
  const logs = e.sheets
    .get('Журнал')
    .getDataRange()
    .getValues()
    .map((r) => r.join(' '));
  assert.ok(
    !logs.some((l) => /перерахунок щохвилини/.test(l)),
    logs.find((l) => /перерахунок/.test(l)),
  );
});

/**
 * Черга змін, як у Google: запис у таблицю відкладається до flush(), читання з неї чи кінця виконання.
 * Щойно виконання звільняє блокування, під яким писало в таблицю, стартує наступне — з власною чергою.
 */
function queueEnv({ atomicAppend = [] } = {}) {
  const e = env();
  const base = e.ctx.LockService.getScriptLock;
  let queue = [];
  let applying = false;
  let wrote = false;
  const waiting = [];
  const flush = () => {
    if (applying) return;
    applying = true;
    while (queue.length) queue.shift()();
    applying = false;
  };
  const write = (fn) => {
    wrote = true;
    queue.push(fn);
  };
  for (const sh of e.sheets.values()) {
    for (const m of ['insertRowBefore', 'deleteRow', 'deleteRows', 'appendRow']) {
      // appendRow у Google атомарний: одночасні виклики не затирають один одного й не чекають flush()
      if (m === 'appendRow' && atomicAppend.includes(sh.getName())) continue;
      const orig = sh[m].bind(sh);
      sh[m] = (...a) => write(() => orig(...a));
    }
    const lastRow = sh.getLastRow.bind(sh);
    sh.getLastRow = () => (flush(), lastRow());
    const getRange = sh.getRange.bind(sh);
    sh.getRange = (...a) => {
      const r = getRange(...a);
      const p = new Proxy(r, {
        get(_t, k) {
          if (/^(set(Value|Formula)|clearContent$)/.test(String(k)))
            return (...x) => (write(() => r[k](...x)), p);
          if (/^(get(Value|Display|Formula|DataValid)|createTextFinder$)/.test(String(k))) flush();
          return r[k];
        },
      });
      return p;
    };
  }
  const execute = (fn) => {
    const outer = [queue, wrote];
    queue = [];
    wrote = false;
    try {
      return fn();
    } finally {
      flush();
      [queue, wrote] = outer;
    }
  };
  e.ctx.SpreadsheetApp.flush = flush;
  e.ctx.LockService.getScriptLock = () => ({
    ...base(),
    waitLock() {
      wrote = false;
    },
    releaseLock() {
      if (wrote && waiting.length) waiting.shift()();
    },
  });
  /** Паралельні виконання: кожне наступне починається, щойно попереднє відпустило блокування запису. */
  e.parallel = (fns) => {
    const out = [];
    fns.forEach((fn, i) => waiting.push(() => (out[i] = execute(fn))));
    while (waiting.length) waiting.shift()();
    return out;
  };
  return e;
}
const idsIn = (e, sheet) =>
  e.sheets
    .get(sheet)
    .getDataRange()
    .getValues()
    .slice(1)
    .map((r) => r[0]);
const logText = (e) =>
  e.sheets
    .get('Журнал')
    .getDataRange()
    .getValues()
    .map((r) => r.join(' '))
    .join('\n');

test('мок черги: запис під блокуванням без flush() губить рядок і лишає порожній', () => {
  const e = queueEnv();
  const sh = e.sheets.get('Заявки');
  const naive = (id) => () => {
    const lock = e.ctx.LockService.getScriptLock();
    lock.waitLock(1);
    sh.insertRowBefore(2);
    sh.getRange(3, 1).getValue(); // читання застосовує вставку, але не наступний запис
    sh.getRange(2, 1).setValue(id);
    lock.releaseLock();
  };
  e.parallel([naive('A'), naive('B')]);
  const ids = idsIn(e, 'Заявки');
  assert.equal(ids.filter(Boolean).length, 1, JSON.stringify(ids));
});

test('withLock_: flush() лише з flush: true — до releaseLock(); блокування звільняється і після помилок', () => {
  const e = env();
  const calls = [];
  const lock = (name) => () => ({
    waitLock() {
      calls.push(name);
    },
    tryLock: () => (calls.push(name), true),
    releaseLock: () => calls.push('release'),
  });
  e.ctx.LockService.getScriptLock = lock('script');
  e.ctx.LockService.getDocumentLock = lock('doc');
  e.ctx.SpreadsheetApp.flush = () => calls.push('flush');
  assert.equal(
    e.gs.withLock_(() => 7),
    7,
  );
  assert.deepEqual(calls, ['script', 'release'], 'без flush: true — без flush()');
  calls.length = 0;
  assert.equal(
    e.gs.withLock_(() => 8, { flush: true }),
    8,
  );
  assert.deepEqual(calls, ['doc', 'flush', 'release'], 'зміни таблиці — блокування документа і flush()');
  e.ctx.SpreadsheetApp.flush = () => {
    throw new Error('flush');
  };
  assert.throws(() => e.gs.withLock_(() => 7, { flush: true }), /flush/);
  assert.throws(
    () =>
      e.gs.withLock_(
        () => {
          throw new Error('fn');
        },
        { flush: true },
      ),
    /fn/,
  );
  calls.length = 0;
  e.ctx.LockService.getDocumentLock = () => ({
    tryLock: () => false,
    releaseLock: () => calls.push('release'),
  });
  assert.equal(
    e.gs.withLock_(() => 9, { flush: true, skipIfBusy: true }),
    e.gs.LOCK_BUSY,
  );
  assert.deepEqual(calls, [], 'не взяли — і не відпускаємо');
});

test('removeBlankLeadRows: план нічого не змінює; apply видаляє лише порожні рядки серед даних', () => {
  const e = env();
  const sh = e.sheets.get('Заявки');
  const put = (r, c, v) => sh.getRange(r, c).setValue(v);
  put(3, 1, 'RK-2026-0001');
  put(4, 12, false); // лише прапорець FALSE — порожній
  put(5, 17, 12); // лише «Час відповіді» — порожній
  put(6, 6, 'Без номера');
  put(8, 12, true); // відмічений прапорець — дані
  put(9, 1, 'RK-2026-0002');
  put(10, 12, false); // вільні рядки під даними не чіпаємо
  put(11, 12, false);
  const eq = e.sheets.get('Обладнання');
  eq.getRange(3, 1).setValue('EQ-2026-0001');
  const snap = () => JSON.stringify([sh, eq].map((s) => s.getDataRange().getValues()));
  const before = snap();

  const want = [
    { sheet: 'Заявки', rows: [2, 4, 5, 7] },
    { sheet: 'Обладнання', rows: [2] },
  ];
  const plain = (x) => JSON.parse(JSON.stringify(x));
  assert.deepEqual(plain(e.gs.removeBlankLeadRows()), { apply: false, changes: want });
  assert.equal(snap(), before);
  assert.match(logText(e), /план, нічого не змінено.*порожніх рядків 4 \(2, 4, 5, 7\)/);

  assert.deepEqual(plain(e.gs.removeBlankLeadRowsApply()), { apply: true, changes: want });
  assert.deepEqual(idsIn(e, 'Заявки'), ['RK-2026-0001', '', '', 'RK-2026-0002', '', '']);
  assert.equal(row(e, 'Заявки', 3)["Ім'я"], 'Без номера');
  assert.equal(sh.val(4, 12), true);
  assert.deepEqual(idsIn(e, 'Обладнання'), ['EQ-2026-0001']);
  assert.ok(e.gs.removeBlankLeadRows().changes.every((c) => c.rows.length === 0));
});

test('GET status&id: лише з ключем і лише про [SMOKE]; порожні рядки; звичайний status без змін', () => {
  const e = env();
  const real = post(e, lead()).id;
  const smoke = post(e, lead({ smoke: true, phone: '0671112233' })).id;
  e.sheets.get('Заявки').insertRowBefore(3);
  const st = (p) => JSON.parse(e.gs.doGet({ parameter: { action: 'status', ...p } }).content);
  assert.deepEqual(st({ id: smoke }), { ok: false, error: 'key' });
  assert.deepEqual(st({ id: smoke, key: KEY }), {
    ok: true,
    id: smoke,
    found: true,
    rows: [4],
    inbox: ['перенесено'],
    blankTotal: 1,
    blankTop: [3],
  });
  // ще у «Вхідних»
  const fresh = postRaw(e, lead({ smoke: true, phone: '0671112234' })).id;
  assert.deepEqual(
    [st({ id: fresh, key: KEY }).found, st({ id: fresh, key: KEY }).inbox],
    [false, ['у черзі']],
  );
  drain(e);
  assert.deepEqual(st({ id: fresh, key: KEY }).inbox, ['нова']);
  assert.deepEqual(st({ id: real, key: KEY }).inbox, [], 'і про справжні у «Вхідних» теж');
  assert.equal(st({ id: real, key: KEY }).found, false, 'про справжні заявки не розповідаємо');
  assert.equal(typeof st({}).open, 'boolean');
});

// ---------- «Вхідні»: сайт пише лише сюди, syncInbox_() переносить у «Заявки» ----------

/** Черга заявок (Script Properties) → «Вхідні», без перенесення в «Заявки». */
const drain = (e) =>
  e.gs.withLock_(
    () => {
      const sh = e.gs.inboxSheet_();
      const stash = e.gs.readStash_(sh);
      e.gs.logRows_(stash.log, e.gs.logStart_(stash.log.length));
      e.gs.writeStash_(sh, stash);
      e.gs.checkStash_(sh, stash);
      e.gs.dropStash_(stash);
    },
    { flush: true },
  );
const stashed = (e) => [...e.propStore.keys()].filter((k) => k.startsWith('IN_'));
/** Рядки «Вхідних» (спершу забирає чергу — як перший крок перенесення). */
const inboxRows = (e, { noDrain = false } = {}) => (
  noDrain || drain(e),
  e.sheets
    .get('Вхідні')
    .getDataRange()
    .getValues()
    .slice(1)
    .map((r) => ({ id: r[1], kind: r[2], data: r[3], state: r[6], row: r[8], error: r[9] }))
);
/** «Помилки» у «Вхідних» — так, ніби з останньої спроби минуло 11 хв (повтор — не раніше ніж через 10). */
const ageErrors = (e) => {
  const sh = e.sheets.get('Вхідні');
  for (let r = 2; r <= sh.getLastRow(); r++)
    if (sh.getRange(r, 7).getValue() === 'помилка')
      sh.getRange(r, 8).setValue(new Date(Date.now() - 11 * 60000));
};
const many = (n, over = {}) =>
  Array.from({ length: n }, (_, i) =>
    lead({ phone: '06733300' + String(i).padStart(2, '0'), submissionId: 'many-' + i + '-abcdef', ...over }),
  );

test('setup(): «Вхідні» прихований, заголовки A–J, тригер syncInbox — один, без дублів', () => {
  const triggers = [];
  const e = env();
  e.ctx.ScriptApp.getProjectTriggers = () => triggers.map((h) => ({ getHandlerFunction: () => h }));
  e.ctx.ScriptApp.newTrigger = (h) => {
    const b = { timeBased: () => b, everyMinutes: () => b, create: () => triggers.push(h) };
    return b;
  };
  e.gs.setup();
  e.gs.setup();
  const sh = e.sheets.get('Вхідні');
  assert.ok(sh.isSheetHidden());
  assert.deepEqual(sh.getRange(1, 1, 1, 10).getValues()[0], [
    'Отримано',
    '№',
    'Тип',
    'Дані',
    'Папка фото',
    'Фото, шт',
    'Стан',
    'Перенесено',
    'Рядок у «Заявках»',
    'Помилка',
  ]);
  assert.deepEqual(triggers, ['minuteTick']);
  const settings = e.sheets.get('Налаштування').getDataRange().getValues().flat();
  assert.ok(!settings.includes('Нові заявки зверху'), 'параметр прибрано');
});

test('регрес: handleLead_ пише лише у «Вхідні» — «Заявки» й «Обладнання» не чіпає', () => {
  const e = env();
  const writes = [];
  for (const name of ['Заявки', 'Обладнання']) {
    const sh = e.sheets.get(name);
    for (const m of ['appendRow', 'insertRowBefore', 'insertRowsAfter', 'deleteRow', 'deleteRows'])
      sh[m] = () => writes.push(name + '.' + m);
    const getRange = sh.getRange.bind(sh);
    sh.getRange = (...a) => {
      const r = getRange(...a);
      return new Proxy(r, {
        get: (t, k) =>
          /^(set|clear|insert)/.test(String(k)) ? () => writes.push(name + '.' + String(k)) : t[k],
      });
    };
  }
  const a = postRaw(e, lead({ photos: [{ name: '1.png', mime: 'image/png', data: PNG }] }));
  const b = postRaw(e, lead({ product: 'EN21', phone: '0671112233' }));
  assert.ok(a.ok && b.ok);
  assert.deepEqual(writes, []);
  assert.deepEqual(
    inboxRows(e).map((r) => [r.id, r.kind, r.state]),
    [
      [a.id, 'RK', 'нова'],
      [b.id, 'EQ', 'нова'],
    ],
  );
  assert.doesNotMatch(e.gs.handleLead_.toString(), /writeLead|SH\.LEADS|SH\.EQUIP|setValues/);
});

/**
 * appendRow як у Google при одночасних виконаннях: номер рядка береться в момент виклику, а інше виконання,
 * що прийшло в цей момент (і не чекає на блокування), бере той самий рядок — один запис затирає інший.
 */
function racyInboxEnv() {
  const e = env();
  const sh = e.sheets.get('Вхідні');
  const pending = [];
  let held = 0;
  const base = e.ctx.LockService.getScriptLock;
  e.ctx.LockService.getScriptLock = () => ({
    ...base(),
    waitLock() {
      held++;
    },
    tryLock: () => (held++, true),
    releaseLock() {
      held--;
      if (!held && pending.length) pending.shift()();
    },
  });
  const lastRow = sh.getLastRow.bind(sh);
  sh.appendRow = (vals) => {
    const r = lastRow() + 1;
    if (!held && pending.length) pending.shift()(); // інше виконання вклинюється між вибором рядка і записом
    vals.forEach((v, i) => (sh.cell(r, i + 1, true).v = v));
  };
  e.pending = pending;
  e.race = (bodies) => {
    const out = [];
    bodies.slice(1).forEach((b, i) => pending.push(() => (out[i + 1] = postRaw(e, b))));
    out[0] = postRaw(e, bodies[0]);
    while (pending.length) pending.shift()();
    return out;
  };
  return e;
}

test('мок: одночасні appendRow без блокування затирають рядки (як у живому тесті 24.12)', () => {
  const e = racyInboxEnv();
  const sh = e.sheets.get('Вхідні');
  for (const id of ['A', 'B', 'C']) e.pending.push(() => sh.appendRow(['t', id]));
  sh.appendRow(['t', 'X']);
  assert.ok(inboxRows(e).length < 4, JSON.stringify(inboxRows(e)));
});

test('приймання не пише в таблицю взагалі: 10 заявок → 10 ключів у черзі; перенесення → «Вхідні», «Заявки», «Журнал»', () => {
  const e = env();
  const writes = [];
  for (const sh of e.sheets.values()) {
    const name = sh.getName();
    const orig = { appendRow: sh.appendRow, getRange: sh.getRange };
    sh.appendRow = (...a) => (e.inRequest && writes.push(name + '.appendRow'), orig.appendRow.apply(sh, a));
    sh.getRange = (...a) => {
      const r = orig.getRange.apply(sh, a);
      return new Proxy(r, {
        get: (t, k) =>
          /^(set|clear|insert)/.test(String(k)) && e.inRequest
            ? (...x) => (writes.push(name + '.' + String(k)), t[k](...x))
            : t[k],
      });
    };
  }
  const flushes = [];
  e.ctx.SpreadsheetApp.flush = () => e.inRequest && flushes.push(1);
  e.inRequest = true;
  const res = many(10).map((b) => postRaw(e, b));
  e.inRequest = false;
  assert.ok(
    res.every((r) => r.ok),
    JSON.stringify(res),
  );
  assert.deepEqual(writes, [], 'жодного запису в таблицю з запиту сайту');
  assert.deepEqual(flushes, [], 'і жодного flush()');
  const ids = res.map((r) => r.id);
  assert.equal(new Set(ids).size, 10);
  assert.deepEqual(stashed(e).sort(), ids.map((id) => 'IN_' + id).sort());
  const out = e.gs.syncInbox_();
  assert.deepEqual([out.queued, out.moved], [10, 10]);
  assert.deepEqual(stashed(e), [], 'черга порожня');
  assert.deepEqual(
    inboxRows(e)
      .map((r) => r.id)
      .sort(),
    [...ids].sort(),
  );
  assert.deepEqual(idsIn(e, 'Заявки').sort(), [...ids].sort(), 'кожна рівно один раз');
  for (const id of ids) assert.match(logText(e), new RegExp('Нова заявка ' + id + ' .* с: перевірки'));
});

test('черга: запис перевіряється (не з’явився → повтор); повторне перенесення не дублює; ключ без «Вхідних» не губиться', () => {
  const e = env();
  const props = e.ctx.PropertiesService.getScriptProperties();
  let n = 0;
  e.ctx.PropertiesService.getScriptProperties = () => ({
    ...props,
    setProperty: (k, v) => (k.startsWith('IN_') && n++ === 0 ? undefined : props.setProperty(k, v)),
  });
  const a = postRaw(e, lead());
  assert.ok(n >= 2, 'повтор після «тихої» невдачі');
  assert.deepEqual(stashed(e), ['IN_' + a.id]);
  e.ctx.PropertiesService.getScriptProperties = () => props;
  // Перенесення впало після запису у «Вхідні», до видалення ключа → наступне не дублює
  const del = props.deleteProperty;
  props.deleteProperty = () => {
    throw new Error('Service failed');
  };
  assert.throws(() => sync(e));
  props.deleteProperty = del;
  assert.deepEqual(stashed(e), ['IN_' + a.id], 'ключ лишився');
  sync(e);
  assert.deepEqual(stashed(e), []);
  assert.deepEqual(
    inboxRows(e).map((r) => r.id),
    [a.id],
    'у «Вхідних» один раз',
  );
  assert.deepEqual(idsIn(e, 'Заявки'), [a.id]);
});

test('заявки, що прийшли під час перенесення, переносить наступний запуск (ключі черги)', () => {
  const e = queueEnv({ atomicAppend: ['Вхідні', 'Журнал'] });
  e.parallel(many(4).map((b) => () => postRaw(e, b)));
  const flush = e.ctx.SpreadsheetApp.flush;
  let once = true;
  e.ctx.SpreadsheetApp.flush = () => {
    flush();
    if (once) {
      once = false;
      many(3, { submissionId: undefined })
        .map((b, i) => ({ ...b, phone: '06744400' + i }))
        .forEach((b) => postRaw(e, b));
    }
  };
  assert.equal(e.gs.syncInbox_().moved, 4);
  assert.equal(stashed(e).length, 3, 'нові — у черзі, наступний запуск їх побачить без кешу');
  assert.equal(e.gs.syncInbox_().moved, 3, 'звичайний запуск тригера — без force');
  assert.equal(idsIn(e, 'Заявки').length, 7);
  assert.equal(e.gs.syncInbox_().skipped, true, 'нових немає — аркуш не читаємо');
});

test('повторний syncInbox_ нічого не дублює; перенесені рядки не перечитуються (INBOX_FROM)', () => {
  const e = env();
  many(3).forEach((b) => postRaw(e, b));
  assert.equal(sync(e).moved, 3);
  const before = JSON.stringify(e.sheets.get('Заявки').getDataRange().getValues());
  const again = sync(e);
  assert.deepEqual([again.moved, again.already], [0, 0]);
  assert.equal(JSON.stringify(e.sheets.get('Заявки').getDataRange().getValues()), before);
  assert.equal(e.propStore.get('INBOX_FROM'), '5');
});

test('збій посеред перенесення → наступний запуск позначає «перенесено» без дублів', () => {
  // 1) запис у «Заявки» пройшов, а позначки у «Вхідних» — ні (виняток до позначок)
  const e = env();
  many(2).forEach((b) => postRaw(e, b));
  const inbox = e.sheets.get('Вхідні');
  const getRange = inbox.getRange.bind(inbox);
  inbox.getRange = (r, c, nr, nc) => {
    const rg = getRange(r, c, nr, nc);
    if (c !== 7) return rg;
    return new Proxy(rg, {
      get: (t, k) =>
        k === 'setValues'
          ? () => {
              throw new Error('Service Spreadsheets failed');
            }
          : t[k],
    });
  };
  assert.throws(() => sync(e), /Service Spreadsheets failed/);
  assert.equal(idsIn(e, 'Заявки').length, 2, 'рядки вже в «Заявках»');
  assert.ok(inboxRows(e).every((r) => r.state === 'нова'));
  inbox.getRange = getRange;
  const out = sync(e);
  assert.deepEqual([out.moved, out.already], [0, 2]);
  assert.equal(idsIn(e, 'Заявки').length, 2, 'без дублів');
  assert.deepEqual(
    inboxRows(e).map((r) => [r.state, r.row]),
    [
      ['перенесено', 2],
      ['перенесено', 3],
    ],
  );

  // 2) запис у «Заявки» впав після setValues (перевірка не дійшла) → «помилка», потім «перенесено»
  const e2 = env();
  postRaw(e2, lead());
  const write = e2.ctx.writeLeadBatch_;
  e2.ctx.writeLeadBatch_ = (...a) => {
    write(...a);
    throw new Error('timeout після запису');
  };
  const bad = sync(e2);
  assert.equal(bad.errors.length, 1);
  assert.equal(inboxRows(e2)[0].state, 'помилка');
  assert.match(inboxRows(e2)[0].error, /timeout після запису/);
  e2.ctx.writeLeadBatch_ = write;
  assert.equal(sync(e2).already, 0, 'повтор «помилки» — не раніше ніж через 10 хв');
  ageErrors(e2);
  assert.equal(sync(e2).already, 1);
  assert.equal(idsIn(e2, 'Заявки').length, 1);
  assert.equal(inboxRows(e2)[0].state, 'перенесено');
  assert.equal(inboxRows(e2)[0].error, '');
});

test('постійна помилка: 3 спроби, далі не переносить; одне сповіщення; меню пробує ще раз', () => {
  const e = env();
  postRaw(e, lead());
  const write = e.ctx.writeLeadBatch_;
  let writes = 0;
  e.ctx.writeLeadBatch_ = (sh, ...a) => {
    writes++;
    const r = write(sh, ...a);
    sh.getRange(r, 1).setValue('RK-чужий'); // хтось затирає рядок одразу після запису
    return r;
  };
  const alerts = () => tg(e, 'sendMessage').filter((f) => /ще не в таблиці/.test(tgBody(f).text));
  sync(e);
  let r = inboxRows(e)[0];
  assert.equal(r.state, 'помилка');
  assert.match(r.error, /^спроба 1\/3: після запису .* інший номер: «RK-чужий»/);
  assert.equal(alerts().length, 0, 'після першої спроби ще не сповіщаємо');
  ageErrors(e);
  sync(e);
  ageErrors(e);
  sync(e);
  r = inboxRows(e)[0];
  assert.match(r.error, /^спроба 3\/3: .*більше не переношу/);
  assert.equal(writes, 3);
  assert.equal(alerts().length, 1, 'спроби вичерпано — одне повідомлення');
  assert.match(logText(e), /ERROR Вхідні: заявка не в «Заявках»/);
  ageErrors(e);
  sync(e);
  ageErrors(e);
  sync(e);
  assert.equal(writes, 3, 'після 3 спроб автоматично не переносить');
  assert.equal(alerts().length, 1, 'і не шле вдруге');
  // Причину усунули — меню «Оновити заявки зараз» переносить
  e.ctx.writeLeadBatch_ = write;
  assert.equal(e.gs.syncInboxNow().moved, 1);
  assert.equal(inboxRows(e)[0].state, 'перенесено');
  assert.equal(alerts().length, 1);
});

test('дубль у «Вхідних» (той самий номер двічі) → у «Заявки» один раз', () => {
  const e = env();
  const inbox = e.sheets.get('Вхідні');
  const id = postRaw(e, lead()).id;
  drain(e);
  inbox.appendRow(inbox.getRange(2, 1, 1, 10).getValues()[0]); // копія рядка, як після подвійного запису
  postRaw(e, lead({ phone: '0671112299' }));
  assert.deepEqual(
    inboxRows(e).map((r) => r.id),
    [id, id, inboxRows(e)[2].id],
  );
  const out = sync(e);
  assert.deepEqual([out.moved, out.dups], [2, 1]);
  assert.deepEqual(idsIn(e, 'Заявки'), [id, inboxRows(e)[2].id]);
  const rows = inboxRows(e);
  assert.deepEqual(
    rows.map((r) => [r.state, r.row]),
    [
      ['перенесено', 2],
      ['перенесено', 2],
      ['перенесено', 3],
    ],
  );
  assert.match(rows[1].error, /дубль у «Вхідних» \(перший — рядок 2\)/);
  assert.match(logText(e), /WARN Вхідні: дубль/);
  assert.equal(sync(e).moved, 0, 'повтор нічого не додає');
  assert.equal(idsIn(e, 'Заявки').length, 2);
});

test('smoke: true без правильного SMOKE_KEY — звичайна заявка (прапорець ігнорується, ліміт справжніх)', () => {
  for (const props of [{}, { SMOKE_KEY: '' }]) {
    const e = env({ props });
    const plain = { ...lead({ smoke: true }), smokeKey: 'wrong-key-0123456789' };
    const r = post(e, plain);
    assert.equal(r.ok, true);
    const l = row(e, 'Заявки', 2);
    assert.equal(l['Статус'], 'Нова');
    assert.doesNotMatch(String(l['Коментар']), /SMOKE/);
    assert.doesNotMatch(tgBody(tg(e, 'sendMessage').at(-1)).text, /🧪 SMOKE/);
    const noKey = { ...lead({ smoke: true, phone: '0671112233' }) };
    delete noKey.smokeKey;
    post(e, noKey);
    assert.equal(row(e, 'Заявки', 3)['Статус'], 'Нова');
    // і рахуються в загальному ліміті 15, а не в SMOKE
    const more = Array.from({ length: 14 }, (_, i) =>
      postRaw(e, { ...lead({ smoke: true, phone: '06720000' + String(i).padStart(2, '0') }), smokeKey: 'x' }),
    );
    assert.equal(more.filter((x) => x.error === 'rate').length, 1, JSON.stringify(props));
  }
});

test('один тригер щохвилини: minuteTick переносить «Вхідні» і читає кнопки; setup прибирає старі', () => {
  const triggers = ['pollTelegram', 'syncInbox', 'tick'];
  const e = env();
  e.ctx.ScriptApp.getProjectTriggers = () => triggers.map((h) => ({ getHandlerFunction: () => h, h }));
  e.ctx.ScriptApp.deleteTrigger = (t) => triggers.splice(triggers.indexOf(t.h), 1);
  e.ctx.ScriptApp.newTrigger = (h) => {
    const b = { timeBased: () => b, everyMinutes: () => b, create: () => triggers.push(h) };
    return b;
  };
  e.gs.setup();
  assert.deepEqual(triggers, ['minuteTick'], 'і tick теж: його робить minuteTick');
  postRaw(e, lead());
  e.ctx.isOpenAt_ = () => true;
  const calls = [];
  e.ctx.tgApi_ = (m) => (calls.push(m), { ok: true, result: [] });
  e.gs.minuteTick();
  assert.equal(inboxRows(e)[0].state, 'перенесено');
  assert.ok(calls.includes('getUpdates'));
});

test('?action=open&id: рядок заявки; ще у «Вхідних» — спершу переносить; невідомий номер — лише аркуш', () => {
  const e = env();
  const a = post(e, lead()).id;
  const b = postRaw(e, lead({ phone: '0671112233' })).id;
  const open = (id) => e.gs.doGet({ parameter: { action: 'open', id } }).html;
  assert.match(open(a), /#gid=\d+&range=A2"/);
  assert.equal(inboxRows(e)[1].state, 'нова');
  assert.match(open(b), /#gid=\d+&range=A3"/, 'знайдено після перенесення');
  assert.equal(inboxRows(e)[1].state, 'перенесено');
  assert.match(open('RK-2026-9999'), /#gid=\d+"/);
  assert.doesNotMatch(open('<b>x'), /range=|<b>/);
});

test('кнопка «Беру» на заявку, якої ще немає в «Заявках», спершу переносить і знаходить рядок', () => {
  const e = env();
  const id = postRaw(e, lead()).id;
  assert.equal(e.gs.locateLead_(id), null, 'ще у «Вхідних»');
  const res = e.gs.processUpdate_({
    update_id: 50,
    callback_query: {
      id: 'q50',
      from: { id: 111, first_name: 'Oleh' },
      data: 'take:' + id,
      message: { chat: { id: -100 }, message_id: 7 },
    },
  });
  assert.equal(res, 'taken');
  const loc = e.gs.locateLead_(id);
  assert.ok(loc && loc.row === 2);
  assert.equal(row(e, 'Заявки', 2)['Відповідальний'], 'Oleh');
  assert.equal(inboxRows(e)[0].state, 'перенесено');
});

test('pollTelegram: спершу переносить «Вхідні»', () => {
  const e = env();
  postRaw(e, lead());
  e.ctx.isOpenAt_ = () => true;
  e.ctx.tgApi_ = () => ({ ok: true, result: [] });
  e.gs.pollTelegram();
  assert.equal(inboxRows(e)[0].state, 'перенесено');
});

test('завислі: «нова» понад 5 хв (не вмістилась у пакет) → одне сповіщення; помилка запису — одне', () => {
  const e = env();
  // 52 заявки напряму у «Вхідні» (без лімітів сайту): за раз переноситься 50
  for (let i = 0; i < 52; i++) {
    const l = e.gs.buildLead_(
      lead({ phone: '0675550' + String(i).padStart(3, '0') }),
      '+38067555' + i,
      false,
    );
    l.id = 'RK-2026-' + String(100 + i).padStart(4, '0');
    l.created = new Date(Date.now() - 6 * 60000);
    e.gs.stashLead_(l);
  }
  const alerts = () => tg(e, 'sendMessage').filter((f) => /ще не в таблиці/.test(tgBody(f).text));
  const a = sync(e);
  assert.deepEqual([a.moved, a.left], [50, 2]);
  assert.equal(alerts().length, 2, 'дві, що чекають понад 5 хв');
  assert.match(tgBody(alerts()[0]).text, /RK-2026-0150 ще не в таблиці: чекає з/);
  sync(e);
  assert.equal(idsIn(e, 'Заявки').length, 52);
  sync(e);
  assert.equal(alerts().length, 2, 'повторно не шле');
  assert.equal((logText(e).match(/ERROR Вхідні: заявка не в/g) || []).length, 2);
});

test('формули в даних: =1+1 лишається текстом і у «Вхідних», і в «Заявках»', () => {
  const e = env();
  postRaw(e, lead({ name: '=1+1', company: '+cmd', city: '@SUM(A1)', comment: '-2+3', type: 'company' }));
  const d = inboxRows(e)[0].data;
  assert.equal(d[0], '{', 'JSON-рядок, не формула');
  assert.equal(JSON.parse(d).name, '=1+1');
  sync(e);
  const sh = e.sheets.get('Заявки');
  const l = row(e, 'Заявки', 2);
  assert.equal(l["Ім'я"], "'=1+1");
  assert.equal(l['Компанія'], "'+cmd");
  assert.equal(l['Місто / звідки забрати'], "'@SUM(A1)");
  assert.equal(l['Коментар'], "'-2+3");
  for (let c = 1; c <= 26; c++)
    if (c !== 13) assert.equal(sh.getRange(2, c).getFormula(), '', 'колонка ' + c);
});

test('фото: посилання на папку з «Вхідних» стає HYPERLINK у «Заявках»; Telegram — одразу, без кнопки до рядка', () => {
  const e = env();
  const id = postRaw(e, lead({ photos: [{ name: '1.png', mime: 'image/png', data: PNG }] })).id;
  const r = inboxRows(e)[0];
  assert.match(
    String(e.sheets.get('Вхідні').getRange(2, 5).getValue()),
    /drive\.google\.com\/drive\/folders\//,
  );
  assert.equal(e.sheets.get('Вхідні').getRange(2, 6).getValue(), 1);
  assert.equal(r.id, id);
  assert.equal(tg(e, 'sendMessage').length, 1, 'Telegram — не чекаючи перенесення');
  sync(e);
  assert.match(
    e.sheets.get('Заявки').getRange(2, 13).getFormula(),
    /^=HYPERLINK\("https:\/\/drive.*","📁 1 фото"\)$/,
  );
});

test('SMOKE рахується окремим загальним лічильником: 20 тестових не з’їдають ліміт справжніх', () => {
  const e = env();
  const smoke = many(20, { smoke: true }).map((b) => postRaw(e, b));
  assert.ok(smoke.every((r) => r.ok));
  const real = Array.from({ length: 16 }, (_, i) =>
    postRaw(e, lead({ phone: '06722200' + String(i).padStart(2, '0') })),
  );
  assert.equal(real.filter((r) => r.ok).length, 15, 'ліміт справжніх — як був');
  const more = Array.from({ length: 21 }, (_, i) =>
    postRaw(e, lead({ smoke: true, phone: '06711100' + String(i).padStart(2, '0') })),
  );
  assert.equal(more.filter((r) => r.error === 'rate').length, 1, 'і в SMOKE є межа (40)');
});

test('чистка «Вхідних»: перенесені старші за 30 днів зверху видаляються, INBOX_FROM зсувається', () => {
  const e = env();
  many(3).forEach((b) => postRaw(e, b));
  sync(e);
  const sh = e.sheets.get('Вхідні');
  sh.getRange(2, 1).setValue(new Date(Date.now() - 31 * 86400000));
  sh.getRange(3, 1).setValue(new Date(Date.now() - 31 * 86400000));
  assert.equal(e.gs.cleanupInbox_(), 2);
  assert.equal(inboxRows(e).length, 1);
  assert.equal(e.propStore.get('INBOX_FROM'), '3');
  postRaw(e, lead({ phone: '0679990011' }));
  assert.equal(sync(e).moved, 1);
  assert.equal(idsIn(e, 'Заявки').length, 4);
});

test('«Вхідних» немає (setup() не запускали), блокування документа зайняте → заявка в черзі; перенесення створює аркуш', () => {
  const e = env();
  e.sheets.delete('Вхідні');
  const doc = e.ctx.LockService.getDocumentLock;
  e.ctx.LockService.getDocumentLock = () => ({
    waitLock() {
      throw new Error('Lock timeout: another process was holding the lock for too long.');
    },
    tryLock: () => false,
    releaseLock() {},
  });
  const a = postRaw(e, lead());
  const b = postRaw(e, lead({ phone: '0671112233' }));
  assert.ok(a.ok && b.ok);
  assert.equal(e.sheets.get('Вхідні'), undefined, 'запит сайту аркуш не створює');
  assert.deepEqual(stashed(e).sort(), ['IN_' + a.id, 'IN_' + b.id].sort());
  assert.doesNotMatch(tgBody(tg(e, 'sendMessage').at(-1)).text, /НЕ ЗАПИСАНО/);
  assert.equal(e.gs.syncInbox_().busy, true, 'перенесення чекає своєї черги');
  e.ctx.LockService.getDocumentLock = doc;
  assert.equal(sync(e).moved, 2);
  assert.ok(e.sheets.get('Вхідні').isSheetHidden());
  assert.equal(e.sheets.get('Вхідні').getRange(1, 2).getValue(), '№');
  assert.deepEqual(
    inboxRows(e).map((r) => r.id),
    [a.id, b.id],
  );
});

test('токен бота не потрапляє в «Журнал»: помилка UrlFetchApp з адресою', () => {
  const TOKEN = '9092988167:AAFakeTokenForTests_0123456789abcdef';
  const e = env({ props: { TG_TOKEN: TOKEN } });
  e.ctx.UrlFetchApp.fetch = (url) => {
    throw new Error('Invalid argument: ' + url);
  };
  assert.throws(
    () => e.gs.tgApi_('getUpdates', {}),
    (err) => !err.message.includes('AAFake') && /getUpdates/.test(err.message),
  );
  e.gs.log_('ERROR', 'x', 'адреса https://api.telegram.org/bot' + TOKEN + '/getUpdates');
  assert.doesNotMatch(logText(e), /AAFake/);
});

test('«Інструкція»: розділи про заявки й прайс; підказки на заголовках «Заявок» і «Прайсу»', () => {
  const e = env();
  const text = e.sheets
    .get('Інструкція')
    .getDataRange()
    .getValues()
    .map((r) => r.join(' '))
    .join('\n');
  for (const s of ['1. Заявки', '2. Обладнання', '3. Прайс', 'Оновити заявки зараз', 'НЕ ЗАПИСАНО'])
    assert.ok(text.includes(s), s);
  assert.doesNotMatch(text, /TG_TOKEN|FORM_KEY|SMOKE_KEY/, 'без назв секретів');
  assert.match(e.sheets.get('Заявки').getRange(1, 14).getNote(), /Етап роботи/);
  assert.match(e.sheets.get('Прайс').getRange(2, 12).getNote(), /не змінюйте/);
  e.gs.setup();
  assert.equal(e.sheets.get('Інструкція').getLastRow(), text.split('\n').length, 'перезапис без дублювання');
});

test('приймання бере блокування один раз (ліміт і номер разом) і жодного разу — блокування документа', () => {
  const e = env();
  const taken = [];
  e.ctx.LockService.getScriptLock = () => ({
    waitLock: () => taken.push('script'),
    tryLock: () => true,
    releaseLock() {},
  });
  e.ctx.LockService.getDocumentLock = () => ({
    waitLock: () => taken.push('doc'),
    tryLock: () => true,
    releaseLock() {},
  });
  assert.equal(postRaw(e, lead()).ok, true);
  assert.deepEqual(taken, ['script']);
  taken.length = 0;
  postRaw(e, lead({ phone: '0671112233' }));
  postRaw(e, lead({ phone: '0671112233' }));
  postRaw(e, lead({ phone: '0671112233' }));
  assert.deepEqual(postRaw(e, lead({ phone: '0671112233' })), { ok: false, error: 'rate' });
  assert.deepEqual(taken, ['script', 'script', 'script', 'script'], 'і для відмови за лімітом — одне');
});

test('перенесення черги пише «Журнал» одним записом, а не appendRow на кожну заявку', () => {
  const e = env();
  many(10).forEach((b) => postRaw(e, b));
  const log = e.sheets.get('Журнал');
  let appends = 0;
  const orig = log.appendRow.bind(log);
  log.appendRow = (v) => (appends++, orig(v));
  const before = log.getLastRow();
  assert.equal(sync(e).queued, 10);
  assert.equal(appends, 0, 'жодного appendRow у «Журнал» за 10 заявок');
  assert.equal(log.getLastRow() - before, 10);
  assert.match(logText(e), /Нова заявка RK-\d{4}-\d{4} · Прийом кабелю · \+38067\*\*\*\d{4}/);
  assert.doesNotMatch(logText(e), /\+380673330/, 'телефони замасковано');
});

test('заповнені аркуші: перенесення черги додає рядки у «Вхідні» і «Журнал», а не падає', () => {
  const e = env();
  // Як у Google: рядків стільки, скільки є; запис за межею — помилка; insertRowsAfter додає
  for (const name of ['Вхідні', 'Журнал']) {
    const sh = e.sheets.get(name);
    let max = sh.getLastRow();
    sh.getMaxRows = () => max;
    sh.insertRowsAfter = (_r, n) => (max += n);
    const getRange = sh.getRange.bind(sh);
    sh.getRange = (a, b, nr = 1, nc = 1) => {
      if (typeof a === 'number' && a + nr - 1 > max)
        throw new Error('Ці координати діапазону виходять за межі аркуша: ' + name);
      return getRange(a, b, nr, nc);
    };
  }
  many(5).forEach((b) => postRaw(e, b));
  const out = sync(e);
  assert.deepEqual([out.queued, out.moved], [5, 5]);
  assert.equal(inboxRows(e).length, 5);
  assert.equal((logText(e).match(/Нова заявка RK-/g) || []).length, 5);
  assert.ok(e.sheets.get('Вхідні').getMaxRows() >= 6 + 100, 'запас рядків');
});

// ---------- Квота тригерів, черга, службове сховище, тестові заявки ----------

/** Тригери як у Google: список { h, every }; fail.create / fail.delete — відмова сервісу. */
function withTriggers(e, initial = []) {
  const list = initial.map((h) => ({ h, every: h === 'tick' ? 5 : 1 }));
  const log = [];
  const fail = {};
  e.ctx.ScriptApp.getProjectTriggers = () => list.map((x) => ({ getHandlerFunction: () => x.h, x }));
  e.ctx.ScriptApp.deleteTrigger = (t) => {
    if (fail.delete) throw new Error('Service unavailable');
    log.push('-' + t.x.h + t.x.every);
    list.splice(list.indexOf(t.x), 1);
  };
  e.ctx.ScriptApp.newTrigger = (h) => {
    const x = { h, every: 0 };
    const b = {
      timeBased: () => b,
      everyMinutes: (n) => ((x.every = n), b),
      create: () => {
        if (fail.create) throw new Error('Service unavailable');
        log.push('+' + h + x.every);
        list.push(x);
      },
    };
    return b;
  };
  return { list, log, fail, regular: () => list.map((x) => x.h + ':' + x.every) };
}
const at = (t, iso) => t.mock.timers.setTime(new Date(iso).getTime());
const clock = (t, iso) => t.mock.timers.enable({ apis: ['Date'], now: new Date(iso) });

test('порожній minuteTick: без таблиці; одне читання кешу й одне — властивостей', (t) => {
  clock(t, '2026-12-16T10:00:20+02:00'); // середа
  const e = env();
  e.ctx.tgApi_ = () => ({ ok: true, result: [] });
  e.gs.minuteTick(); // перший запуск: графік у кеш, повне читання «Вхідних», роботи tick
  at(t, '2026-12-16T10:01:20+02:00');
  const calls = [];
  const get = e.ss.getSheetByName;
  e.ss.getSheetByName = (n) => (calls.push('аркуш ' + n), get(n));
  const spy = (o) =>
    Object.fromEntries(Object.entries(o).map(([k, f]) => [k, (...a) => (calls.push(k), f(...a))]));
  const props = spy(e.ctx.PropertiesService.getScriptProperties());
  const cache = spy(e.ctx.CacheService.getScriptCache());
  e.ctx.PropertiesService.getScriptProperties = () => props;
  e.ctx.CacheService.getScriptCache = () => cache;
  const r = e.gs.minuteTick();
  assert.deepEqual(
    calls,
    ['getAll', 'getProperties', 'get', 'put', 'remove'],
    'get/put/remove — позначка polling',
  );
  assert.deepEqual(Object.keys(r.ms), ['графік', 'тригер', 'заявки', 'кнопки']);
});

test('доба minuteTick: щохвилини 07:50–18:00, раз на 10 хв решту часу й у вихідні; роботи tick — кожен 5-й запуск', (t) => {
  clock(t, '2026-12-16T00:03:20+02:00');
  const e = env();
  const tr = withTriggers(e, ['minuteTick', 'tick', 'pollTelegram']);
  e.propStore.delete('TICK_MODE'); // як одразу після викладки: старі тригери, setup() не запускали
  e.ctx.tgApi_ = () => ({ ok: true, result: [] });
  let jobs = 0;
  e.ctx.retryTelegramQueue_ = () => jobs++;
  const day = (ymd) => {
    const runs = [];
    jobs = 0;
    for (let m = 0; m < 1440; m++) {
      const hhmm = String((m / 60) | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
      at(t, `${ymd}T${hhmm}:20+02:00`);
      const every = tr.list.find((x) => x.h === 'minuteTick').every;
      if (every === 10 && m % 10 !== 3) continue; // 10-хвилинний тригер — з довільним зсувом
      e.gs.minuteTick();
      runs.push(hhmm);
    }
    return { runs, jobs };
  };
  const wed = day('2026-12-16');
  assert.deepEqual(tr.regular(), ['minuteTick:10'], 'старі tick і pollTelegram прибрано без setup()');
  const work = wed.runs.filter((x) => x >= '08:00' && x < '18:00');
  assert.equal(work.length, 600, 'у робочий час — щохвилини');
  assert.ok(wed.runs.length < 700, 'запусків за добу: ' + wed.runs.length);
  assert.ok(wed.jobs >= 200 && wed.jobs <= 210, 'роботи tick: ' + wed.jobs);
  const sat = day('2026-12-19');
  assert.equal(sat.runs.length, 144, 'вихідний — раз на 10 хв');
});

test('поза графіком 10-хвилинний запуск переносить заявку в будь-яку хвилину', (t) => {
  clock(t, '2026-12-16T22:07:20+02:00');
  const e = env();
  const tr = withTriggers(e, ['minuteTick']);
  e.propStore.delete('TICK_MODE');
  e.ctx.tgApi_ = () => ({ ok: true, result: [] });
  e.gs.minuteTick();
  assert.deepEqual(tr.regular(), ['minuteTick:10']);
  const id = postRaw(e, lead()).id;
  at(t, '2026-12-16T22:17:20+02:00');
  e.gs.minuteTick();
  assert.deepEqual(idsIn(e, 'Заявки'), [id]);
});

test('перемикання тригера: збій створення чи видалення не лишає без minuteTick; наступний запуск виправляє', (t) => {
  clock(t, '2026-12-16T17:59:20+02:00');
  const e = env();
  const tr = withTriggers(e, ['minuteTick']);
  e.ctx.tgApi_ = () => ({ ok: true, result: [] });
  e.gs.minuteTick();
  assert.deepEqual(tr.regular(), ['minuteTick:1']);
  at(t, '2026-12-16T18:03:20+02:00');
  tr.fail.create = true;
  e.gs.minuteTick();
  assert.deepEqual(tr.regular(), ['minuteTick:1'], 'новий не створився — старий працює');
  assert.match(logText(e), /ERROR Тригер minuteTick не вдалося перемкнути на 10 хв/);
  tr.fail.create = false;
  tr.fail.delete = true;
  at(t, '2026-12-16T18:04:20+02:00');
  e.gs.minuteTick();
  assert.deepEqual(tr.regular(), ['minuteTick:1', 'minuteTick:10'], 'зайвий, але не жодного');
  assert.equal((logText(e).match(/не вдалося перемкнути/g) || []).length, 1, 'помилка — раз на годину');
  // Поза графіком щохвилинний, що лишився, працює лише кожну 10-ту хвилину
  postRaw(e, lead());
  at(t, '2026-12-16T18:05:20+02:00');
  e.gs.minuteTick();
  assert.equal(stashed(e).length, 1);
  tr.fail.delete = false;
  at(t, '2026-12-16T18:10:20+02:00');
  e.gs.minuteTick();
  assert.equal(stashed(e).length, 0);
  assert.deepEqual(tr.regular(), ['minuteTick:10']);
  // Тригер видалили вручну → щоденна перевірка ставить знову
  tr.list.length = 0;
  e.gs.dailyMaintenance();
  assert.deepEqual(tr.regular(), ['minuteTick:10']);
});

test('нагадування: одне читання колонок до «Відповідальний» на аркуш; лише «Нова» без відповідального, один раз', (t) => {
  clock(t, '2026-12-18T17:50:00+02:00'); // п'ятниця, за 10 хв до закриття
  const e = env();
  const LC = e.gs.LC;
  const sh = e.sheets.get('Заявки');
  const row = (r, id, iso, status = 'Нова', manager = '') => {
    sh.getRange(r, LC.id).setValue(id);
    sh.getRange(r, LC.created).setValue(new Date(iso));
    sh.getRange(r, LC.status).setValue(status);
    sh.getRange(r, LC.manager).setValue(manager);
  };
  row(2, 'RK-2026-9001', '2026-12-16T10:00:00+02:00'); // понад робочий день — не нагадуємо
  row(3, 'RK-2026-9002', '2026-12-18T17:50:00+02:00', "Зв'язались");
  row(4, 'RK-2026-9003', '2026-12-18T17:50:00+02:00', 'Нова', 'Марія');
  row(5, 'RK-2026-9004', '2026-12-21T08:00:00+02:00'); // щойно
  row(401, 'RK-2026-9005', '2026-12-18T17:50:00+02:00'); // п'ятниця ввечері, далеко за 300-м рядком
  row(402, 'RK-2026-9006', '2026-12-19T12:00:00+02:00'); // субота
  at(t, '2026-12-21T08:06:00+02:00'); // понеділок
  const reads = [];
  for (const s of e.sheets.values()) {
    const getRange = s.getRange.bind(s);
    s.getRange = (...a) =>
      new Proxy(getRange(...a), {
        get: (r, k) => (/^getValue/.test(String(k)) ? () => (reads.push([s.name, ...a]), r[k]()) : r[k]),
      });
  }
  const sent = () =>
    tg(e, 'sendMessage')
      .map((f) => tgBody(f).text)
      .filter((x) => x.includes('⏰'))
      .map((x) => x.match(/RK-2026-\d+/)[0]);
  const run = () => e.gs.sendReminders_(e.gs.getSchedule_(), new Date());
  run();
  assert.deepEqual(sent(), ['RK-2026-9005'], '10 хв у п’ятницю + 6 у понеділок');
  at(t, '2026-12-21T08:16:00+02:00');
  run();
  assert.deepEqual(sent(), ['RK-2026-9005', 'RK-2026-9004', 'RK-2026-9006'], 'і вихідні; повтору немає');
  at(t, '2026-12-21T08:20:00+02:00');
  reads.length = 0;
  run();
  assert.equal(sent().length, 3);
  const lead_ = reads.filter((r) => r[0] === 'Заявки' || r[0] === 'Обладнання');
  assert.ok(
    lead_.length <= 2,
    'нема про що нагадувати — не більше одного читання на аркуш: ' + JSON.stringify(lead_),
  );
  assert.deepEqual(lead_[0].slice(1), [2, 1, 401, LC.manager]);
});

test('повільний запуск → WARN у «Журнал» з часом кроків', () => {
  const e = env();
  let now = 1_000_000;
  const RealDate = e.ctx.Date;
  e.ctx.tgApi_ = () => ({ ok: true, result: [] });
  const origNow = RealDate.now;
  RealDate.now = () => (now += 3000);
  try {
    e.gs.minuteTick();
  } finally {
    RealDate.now = origNow;
  }
  assert.match(logText(e), /WARN minuteTick повільно початок [\d:.]+, код .* мс · разом \d+ мс · графік/);
});

test('«Нова заявка» в «Журналі» завжди повна, навіть якщо перенесення забрало заявку до Telegram (RK-2026-0179)', () => {
  const e = env();
  const send = e.ctx.sendLeadToTelegram_;
  e.ctx.sendLeadToTelegram_ = (...a) => {
    sync(e); // тригер спрацював між чергою і Telegram
    return send(...a);
  };
  const id = postRaw(e, lead()).id;
  e.ctx.sendLeadToTelegram_ = send;
  assert.deepEqual(stashed(e), [], 'IN_ уже забрано, повторного IN_ немає');
  assert.ok(e.propStore.has('MS_' + id));
  sync(e);
  assert.ok(!e.propStore.has('MS_' + id));
  const line = logText(e)
    .split('\n')
    .find((l) => l.includes('Нова заявка ' + id));
  assert.match(line, /ліміт і номер .*черга .*Telegram .*разом/);
  assert.deepEqual(idsIn(e, 'Заявки'), [id], 'один рядок');
});

test('черга: понад 50 заявок або понад 300 КБ у Script Properties → одне попередження', () => {
  const e = env();
  for (let i = 0; i < 51; i++) e.propStore.set('IN_RK-2026-' + String(5000 + i), 'x');
  e.ctx.withLock_ = () => e.gs.LOCK_BUSY; // перенесення зайняте — лише перевірка черги
  e.gs.syncInbox_();
  e.gs.syncInbox_();
  const alerts = () => tg(e, 'sendMessage').filter((f) => /У черзі 51 заявок/.test(tgBody(f).text));
  assert.equal(alerts().length, 1);
  const e2 = env();
  e2.propStore.set('BIG', 'x'.repeat(310 * 1024));
  postRaw(e2, lead());
  sync(e2);
  sync(e2);
  assert.equal(
    tg(e2, 'sendMessage').filter((f) => /Script Properties займають \d+ КБ/.test(tgBody(f).text)).length,
    1,
  );
});

test('знімок прайсу — у прихованому «Службовому», не в Script Properties; старий переноситься', () => {
  const e = env();
  e.propStore.set('PRICE_SNAPSHOT', JSON.stringify({ 'p-old': ['10', '—', '—'] }));
  e.gs.priceSync_('тест');
  assert.ok(!e.propStore.has('PRICE_SNAPSHOT'), 'з Script Properties прибрано');
  const sh = e.sheets.get('Службове');
  assert.ok(sh && sh.isSheetHidden());
  assert.equal(sh.getRange(2, 1).getValue(), 'PRICE_SNAPSHOT');
  const snap = e.gs.storeGet_('PRICE_SNAPSHOT', null);
  assert.equal(typeof snap, 'object');
  // великий знімок — частинами
  const big = Object.fromEntries(Array.from({ length: 3000 }, (_, i) => ['id-' + i, ['12345', '—', '—']]));
  e.gs.storeSet_('PRICE_SNAPSHOT', big);
  assert.deepEqual(JSON.parse(JSON.stringify(e.gs.storeGet_('PRICE_SNAPSHOT', null))), big);
});

test('purgeTestLeads: план запам’ятовує номери; apply — лише вони; без плану нічого; виключення; «видаліть» окремо', () => {
  const e = env();
  const noSnap = () =>
    JSON.stringify(
      [...e.sheets.values()]
        .filter((sh) => !['Журнал', 'Службове'].includes(sh.getName()))
        .map((sh) => sh.getDataRange().getValues()),
    );
  const real = post(e, lead({ name: 'Тестовий Іван', phone: '0671110001' })).id;
  const real2 = post(e, lead({ name: 'Марія', phone: '0671110002', comment: 'тестування кабелю' })).id;
  const smoke = post(
    e,
    lead({ smoke: true, phone: '0671110003', photos: [{ name: '1.png', mime: 'image/png', data: PNG }] }),
  ).id;
  const t1 = post(e, lead({ name: 'ТЕСТ один номер', phone: '0671110004' })).id;
  const t2 = post(e, lead({ phone: '0671110005', utm: { source: 'livetest', medium: 'claude' } })).id;
  const weak = post(e, lead({ phone: '0671110006', comment: 'видаліть мій попередній номер' })).id;
  const excl = post(e, lead({ name: 'Test Ltd', phone: '0671110007' })).id;

  // Без плану — нічого
  const before = noSnap();
  assert.equal(e.gs.purgeTestLeadsApply().noPlan, true);
  assert.equal(noSnap(), before);
  assert.match(logText(e), /Немає плану — нічого не видалено/);

  // План: виключений номер і «видаліть» — окремо
  e.propStore.set('PURGE_EXCLUDE', excl);
  const plan = e.gs.purgeTestLeads();
  assert.deepEqual([...plan.changes[0].ids].sort(), [smoke, t1, t2].sort());
  assert.deepEqual([...plan.weak], [weak]);
  assert.ok(plan.skipped.some((x) => x.startsWith(excl + ' — виключено')));
  assert.equal(plan.changes[2].rows.length, 3, '«Вхідні» — ті самі номери');
  assert.equal(noSnap(), before, 'план — без змін');
  assert.match(logText(e), /Лише «видаліть» у коментарі — НЕ видаляються/);

  // Після плану з'явилась нова тестова заявка — apply її не чіпає; заявка з плану перестала бути тестовою — теж
  const late = post(e, lead({ name: 'ТЕСТ пізній', phone: '0671110008' })).id;
  const sh = e.sheets.get('Заявки');
  sh.getRange(e.gs.locateLead_(t2).row, 4).setValue('google / cpc / kabel'); // UTM виправили
  const folder = [...e.folders.values()].find((f) => f.name === smoke);
  const done = e.gs.purgeTestLeadsApply();
  assert.deepEqual([...done.changes[0].ids].sort(), [smoke, t1].sort());
  assert.ok(done.skipped.some((x) => x.startsWith(late + ' — немає в останньому плані')));
  assert.deepEqual(idsIn(e, 'Заявки').sort(), [real, real2, t2, weak, excl, late].sort());
  assert.ok(!inboxRows(e, { noDrain: true }).some((r) => r.id === smoke || r.id === t1));
  assert.equal(folder.trashed, true, 'папка фото SMOKE — у кошику');
  // План скинуто: повторний apply без нового плану нічого не робить
  assert.equal(e.gs.purgeTestLeadsApply().noPlan, true);
  // includeWeak — «видаліть» теж
  e.gs.purgeTestLeads({ includeWeak: true });
  e.gs.purgeTestLeadsApply();
  assert.ok(!idsIn(e, 'Заявки').includes(weak));
  assert.ok(idsIn(e, 'Заявки').includes(excl), 'виключений лишився');
});

/** Скільки запусків відкривали таблицю: будь-яке getSheetByName поза записом у «Журнал». */
function countOpens(e) {
  const c = { n: 0, on: false };
  const get = e.ss.getSheetByName;
  e.ss.getSheetByName = (n) => ((c.on = true), get(n));
  return {
    run(fn) {
      c.on = false;
      fn();
      if (c.on) c.n++;
      return c.on;
    },
    get n() {
      return c.n;
    },
  };
}

test('доба з графіком 08–20 щодня: без заявок таблицю відкриває лише щогодинний запуск, і вночі теж', (t) => {
  clock(t, '2026-12-19T00:03:20+02:00'); // субота
  const e = env();
  setSchedule(e, DAILY);
  const tr = withTriggers(e, ['minuteTick']);
  e.propStore.delete('TICK_MODE');
  e.ctx.tgApi_ = () => ({ ok: true, result: [] });
  const price = [];
  const check = e.ctx.checkPricesChanged_;
  e.ctx.checkPricesChanged_ = () => (price.push(1), check());
  const opens = countOpens(e);
  let runs = 0;
  for (let m = 0; m < 1440; m++) {
    const hhmm = String((m / 60) | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
    at(t, `2026-12-19T${hhmm}:20+02:00`);
    if (tr.list[0].every === 10 && m % 10 !== 3) continue;
    opens.run(() => e.gs.minuteTick());
    runs++;
  }
  assert.ok(runs >= 790 && runs <= 810, 'запусків: ' + runs);
  assert.ok(opens.n >= 23 && opens.n <= 27, 'з таблицею: ' + opens.n);
  assert.ok(price.length >= 23 && price.length <= 27, 'перевірок прайсу: ' + price.length);
});

test('нагадування через minuteTick: 15–21 хв після заявки, вночі мовчить, уранці — за робочими хвилинами', (t) => {
  clock(t, '2026-12-19T12:00:20+02:00');
  const e = env();
  setSchedule(e, DAILY);
  withTriggers(e, ['minuteTick']);
  e.propStore.set('TICK_MODE', '1');
  const sent = {};
  e.ctx.tgApi_ = (m, p) => {
    if (m === 'sendMessage' && p.text.includes('⏰'))
      sent[p.text.match(/RK-\d+-\d+/)[0]] = new Date().toISOString();
    return { ok: true, result: m === 'getUpdates' ? [] : { message_id: 1 } };
  };
  const go = (from, to) => {
    for (let x = Date.parse(from); x <= Date.parse(to); x += 60000) {
      t.mock.timers.setTime(x);
      e.gs.minuteTick();
    }
  };
  go('2026-12-19T12:00:20+02:00', '2026-12-19T12:07:20+02:00');
  const day = postRaw(e, lead()).id;
  go('2026-12-19T12:08:20+02:00', '2026-12-19T12:40:20+02:00');
  const min = (Date.parse(sent[day]) - Date.parse('2026-12-19T12:07:20+02:00')) / 60000;
  assert.ok(min >= 14.5 && min <= 21, 'хвилин до нагадування: ' + min);
  // Заявка внесена вручну: onEdit знімає позначку
  const sh = e.sheets.get('Заявки');
  const LC = e.gs.LC;
  e.cache.set('remind_at', String(Date.now() + 7200000));
  sh.getRange(9, LC.id).setValue('RK-2026-9100');
  sh.getRange(9, LC.created).setValue(new Date('2026-12-19T12:20:00+02:00'));
  sh.getRange(9, LC.status).setValue('Нова');
  e.gs.onEditInstalled({ range: sh.getRange(9, LC.status), user: { getEmail: () => '' } });
  go('2026-12-19T12:41:20+02:00', '2026-12-19T12:47:20+02:00');
  assert.ok(sent['RK-2026-9100']);
  // Нічна
  go('2026-12-19T19:58:20+02:00', '2026-12-19T20:01:20+02:00');
  t.mock.timers.setTime(Date.parse('2026-12-19T23:00:00+02:00'));
  const night = postRaw(e, lead({ phone: '0671112233' })).id;
  go('2026-12-19T23:00:20+02:00', '2026-12-20T00:10:20+02:00');
  assert.equal(sent[night], undefined);
  go('2026-12-20T07:55:20+02:00', '2026-12-20T08:22:20+02:00');
  assert.ok(sent[night] >= '2026-12-20T06:14' && sent[night] <= '2026-12-20T06:21', sent[night]);
});

test('нагадування не пройшло (Telegram) → повтор за найближчих робіт тика, а не за годину', (t) => {
  clock(t, '2026-12-19T12:00:20+02:00');
  const e = env();
  setSchedule(e, DAILY);
  post(e, lead());
  at(t, '2026-12-19T12:20:20+02:00');
  e.state.tgDown = true;
  assert.equal(e.gs.sendReminders_(e.gs.getSchedule_(), new Date()), Date.now());
  e.state.tgDown = false;
  assert.equal(e.gs.sendReminders_(e.gs.getSchedule_(), new Date()), 0, 'надіслано, чекати нема на що');
});

test('getUpdates: один збій — повтор без ERROR; два поспіль — один ERROR', () => {
  const e = env();
  let fails = 1,
    calls = 0;
  e.ctx.tgApi_ = () => {
    calls++;
    if (fails-- > 0) throw new Error('Недійсна адреса');
    return { ok: true, result: [] };
  };
  e.gs.pollButtons_();
  assert.equal(calls, 2);
  assert.ok(!/ERROR/.test(logText(e)));
  fails = 2;
  e.gs.pollButtons_();
  assert.equal(calls, 4);
  assert.equal((logText(e).match(/ERROR Telegram: getUpdates двічі поспіль/g) || []).length, 1);
});

test('щогодинний запуск: таблиця не відповіла → графік із кешу, тригер не перемикається', (t) => {
  clock(t, '2026-12-19T23:03:20+02:00');
  const e = env();
  const tr = withTriggers(e, ['minuteTick']);
  e.propStore.delete('TICK_MODE');
  e.ctx.tgApi_ = () => ({ ok: true, result: [] });
  e.gs.minuteTick();
  assert.deepEqual(tr.regular(), ['minuteTick:10']);
  at(t, '2026-12-20T00:03:20+02:00');
  e.ctx.getSchedule_ = () => {
    throw new Error('Service timed out');
  };
  e.gs.minuteTick();
  assert.deepEqual(tr.regular(), ['minuteTick:10']);
});

test('onEdit «Налаштувань»: графік → перезбірка сайту; інший параметр → лише кеш', () => {
  const e = env();
  const sh = e.sheets.get('Налаштування');
  e.propStore.delete('DEPLOY_PENDING');
  e.cache.set('cfg', '{}');
  e.gs.onEditInstalled({ range: sh.getRange(15, 2) });
  assert.ok(!e.cache.get('cfg'));
  assert.ok(!e.propStore.get('DEPLOY_PENDING'));
  e.gs.onEditInstalled({ range: sh.getRange(8, 3) });
  assert.equal(e.propStore.get('DEPLOY_PENDING'), '1');
});

test('tickReport_: WARN «повільно» в «Журнал» — не частіше разу на годину для кожного тригера', () => {
  const e = env();
  const slow = (name) => e.gs.tickReport_(name, Date.now() - 6000, { x: 6000 }, '');
  slow('minuteTick');
  slow('minuteTick');
  slow('tick');
  slow('tick');
  const warns = (n) => (logText(e).match(new RegExp('WARN ' + n + ' повільно', 'g')) || []).length;
  assert.equal(warns('minuteTick'), 1);
  assert.equal(warns('tick'), 1);
  e.cache.delete('slow_minuteTick'); // минула година
  slow('minuteTick');
  assert.equal(warns('minuteTick'), 2);
});

test('«помилка» повторюється не раніше ніж через 10 хв; до того аркуш не читається щохвилини', () => {
  const e = env();
  postRaw(e, lead());
  const write = e.ctx.writeLeadBatch_;
  let writes = 0;
  e.ctx.writeLeadBatch_ = () => {
    writes++;
    throw new Error('Service timed out');
  };
  sync(e);
  assert.equal(writes, 1);
  assert.equal(inboxRows(e, { noDrain: true })[0].state, 'помилка');
  assert.ok(!e.cache.get('inbox_dirty'), '«помилка» не ставить позначку «читати щохвилини»');
  let reads = 0;
  const get = e.ss.getSheetByName;
  e.ss.getSheetByName = (n) => (reads++, get(n));
  for (let i = 0; i < 3; i++) e.gs.syncInbox_(); // три «хвилини» тригера
  assert.equal(reads, 0, 'аркуш не відкривався');
  assert.equal(writes, 1, 'і повтору не було');
  e.ss.getSheetByName = get;
  ageErrors(e);
  e.cache.set('inbox_retry_at', String(Date.now() - 1)); // настав час повтору
  e.ctx.writeLeadBatch_ = write;
  assert.equal(e.gs.syncInbox_().moved, 1);
  assert.equal(inboxRows(e, { noDrain: true })[0].state, 'перенесено');
});

/** Лічить перерахунки: flush() або читання таблиці, коли є незавершені записи. onOp / onDone — до і після операції. */
function countRecalcs(e, onOp = () => {}, onDone = () => {}) {
  const c = { recalcs: 0, dirty: false };
  const read = () => {
    if (c.dirty) c.recalcs++;
    c.dirty = false;
  };
  for (const sh of e.sheets.values()) {
    for (const k of ['getLastRow', 'getMaxRows']) {
      const f = sh[k].bind(sh);
      sh[k] = () => (onOp(sh.name + '.' + k), read(), f());
    }
    const append = sh.appendRow.bind(sh);
    const lastRow = Object.getPrototypeOf(sh).getLastRow;
    sh.appendRow = (v) => {
      onOp(sh.name + '.appendRow');
      const keep = sh.getLastRow;
      sh.getLastRow = lastRow;
      append(v);
      sh.getLastRow = keep;
      c.dirty = true;
    };
    const getRange = sh.getRange.bind(sh);
    sh.getRange = (...a) =>
      new Proxy(getRange(...a), {
        get: (t, k) => {
          if (/^set(Value|Formula)/.test(String(k)))
            return (...x) => (
              onOp(sh.name + '.' + k),
              (c.dirty = true),
              t[k](...x),
              onDone(sh.name + '.' + k)
            );
          if (/^get(Value|Formula|DisplayValue)/.test(String(k)))
            return () => (onOp(sh.name + '.' + k), read(), t[k]());
          return t[k];
        },
      });
  }
  e.ctx.SpreadsheetApp.flush = () => (onOp('flush'), read(), onDone('flush'));
  return c;
}

test('перенесення 17 заявок: 2 перерахунки таблиці, один getProperties(), час кожного підкроку', () => {
  const e = env();
  many(14).forEach((b) => postRaw(e, b)); // ліміт справжніх — 15 за 10 хв
  many(3, { smoke: true }).forEach((b, i) =>
    postRaw(e, { ...b, phone: '06755500' + i + '0', submissionId: 'sm-' + i + '-abcdef' }),
  );
  assert.equal(stashed(e).length, 17);
  const props = e.ctx.PropertiesService.getScriptProperties();
  const calls = { getProperties: 0, deleteProperty: 0, setProperties: 0 };
  e.ctx.PropertiesService.getScriptProperties = () => ({
    ...props,
    getProperties: () => (calls.getProperties++, props.getProperties()),
    deleteProperty: (k) => (calls.deleteProperty++, props.deleteProperty(k)),
    setProperties: () => calls.setProperties++,
  });
  const c = countRecalcs(e);
  const out = e.gs.syncInbox_();
  assert.deepEqual([out.queued, out.moved], [17, 17]);
  assert.equal(c.recalcs, 2, 'дані — один, позначки — другий');
  assert.deepEqual(calls, { getProperties: 1, deleteProperty: 34, setProperties: 0 });
  assert.deepEqual(Object.keys(out.ms), [
    'аркуш',
    'властивості',
    'читання «Вхідних»',
    'читання «Заявок»',
    'запис у «Вхідні»',
    '«Журнал»',
    'запис у «Заявки» + перерахунок',
    'перевірка',
    'позначки + перерахунок',
    'INBOX_FROM',
    'завислі',
    'видалення ключів (34)',
    'разом',
  ]);
});

test('збій на будь-якій операції перенесення: наступні запуски доносять усі заявки рівно по одному разу', () => {
  const body = () => [
    ...many(3),
    lead({ phone: '0675550001', group: 'obladnannya', product: 'Преси', submissionId: 'eq-1-abcdef' }),
  ];
  // before — операція не виконалась; after — виконалась, але повернула помилку; kill — далі не працює нічого
  const run = (failAt, mode = 'before') => {
    const e = env();
    const ids = body().map((b) => postRaw(e, b).id);
    let n = 0;
    let armed = true;
    const op = (name) => {
      if (!armed) return;
      n++;
      if (mode === 'kill' ? failAt && n >= failAt : mode === 'before' && n === failAt)
        throw new Error('збій: ' + name);
    };
    const done = (name) => {
      if (armed && mode === 'after' && n === failAt) throw new Error('збій після: ' + name);
    };
    countRecalcs(e, op, done);
    const props = e.ctx.PropertiesService.getScriptProperties();
    e.ctx.PropertiesService.getScriptProperties = () => ({
      ...props,
      getProperties: () => (op('getProperties'), props.getProperties()),
      deleteProperty: (k) => (op('deleteProperty'), props.deleteProperty(k), done('deleteProperty')),
    });
    try {
      sync(e);
    } catch {
      /* тригер пише ERROR; заявки лишаються в черзі */
    }
    armed = false;
    const total = n;
    for (let i = 0; i < 2; i++) {
      ageErrors(e);
      sync(e);
    }
    const label = 'збій (' + mode + ') на операції ' + failAt;
    assert.deepEqual([...idsIn(e, 'Заявки'), ...idsIn(e, 'Обладнання')].sort(), [...ids].sort(), label);
    const rows = inboxRows(e, { noDrain: true });
    assert.deepEqual(rows.map((r) => r.id).sort(), [...ids].sort(), label + ': «Вхідні»');
    assert.ok(
      rows.every((r) => r.state === 'перенесено'),
      label + ': ' + JSON.stringify(rows.map((r) => [r.id, r.state, r.error])),
    );
    assert.deepEqual(stashed(e), [], label + ': черга');
    return total;
  };
  const total = run(0);
  assert.ok(total > 30, 'операцій: ' + total);
  for (const mode of ['before', 'after', 'kill']) for (let k = 1; k <= total; k++) run(k, mode);
});

test('«Вхідні» не записались → виняток, ключі лишаються, позначок немає; наступний запуск доносить', () => {
  const e = env();
  const ids = many(2).map((b) => postRaw(e, b).id);
  const write = e.ctx.writeStash_;
  e.ctx.writeStash_ = () => {}; // «тихо» не записалось
  assert.throws(() => sync(e), /не записалось у «Вхідні»/);
  assert.equal(stashed(e).length, 2);
  assert.equal(e.sheets.get('Вхідні').getLastRow(), 1, 'жодних позначок у порожніх рядках');
  e.ctx.writeStash_ = write;
  assert.equal(sync(e).already, 2, 'у «Заявках» вони вже є — без дублів');
  assert.deepEqual(idsIn(e, 'Заявки').sort(), [...ids].sort());
  assert.deepEqual(stashed(e), []);
});
