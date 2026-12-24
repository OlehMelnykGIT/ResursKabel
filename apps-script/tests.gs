/**
 * tests.gs — тести. Запускати ЛИШЕ на тестовій копії таблиці (Script Properties: ENV=test).
 * Telegram замінено заглушкою TG_STUB, Vercel у ENV=test не викликається.
 *
 * Запуск: у редакторі Apps Script оберіть функцію runTests → «Виконати».
 * (Функції з «_» у кінці приватні й не з'являються в списку запуску.)
 */

const TINY_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function runTests() {
  if (!isTestEnv_()) throw new Error('Тести запускаються лише з ENV=test (тестова копія таблиці).');
  const results = [];
  [testSetup_, testPrices_, testLead_, testButtons_].forEach(function (fn) {
    TG_STUB = { calls: [], fail: false };
    const name = fn.name;
    try {
      fn();
      results.push('✅ ' + name);
    } catch (e) {
      results.push('❌ ' + name + ': ' + e.message);
      console.error(e.stack);
    } finally {
      TG_STUB = null;
    }
  });
  const report = 'Результати тестів\n\n' + results.join('\n');
  log_(
    results.some(function (r) {
      return r.indexOf('❌') === 0;
    })
      ? 'ERROR'
      : 'INFO',
    'runTests',
    results.join(' | '),
  );
  alert_(report);
  return report;
}

function assert_(cond, msg) {
  if (!cond) throw new Error(msg);
}
function eq_(a, b, msg) {
  if (a !== b) throw new Error(msg + ': очікувалось «' + b + '», отримано «' + a + '»');
}

function ensureTestKey_() {
  if (!prop_('FORM_KEY')) setProp_('FORM_KEY', 'test-key-' + Utilities.getUuid());
  return prop_('FORM_KEY');
}
function randPhone_() {
  return '+38067' + String(Math.floor(1000000 + Math.random() * 8999999));
}

function lead_(over) {
  return Object.assign(
    {
      action: 'lead',
      key: prop_('FORM_KEY'),
      hp: '',
      lang: 'uk',
      page: '/service/pryiom-kabeliu',
      referrer: 'https://www.google.com/',
      utm: { source: 'google', medium: 'cpc', campaign: 'kabel', term: '', content: '' },
      type: 'person',
      name: 'ТЕСТ <b>Олег</b>',
      phone: randPhone_(),
      company: '',
      city: 'Миколаїв',
      group: 'pryiom-kabeliu',
      weight: '300',
      pickup: true,
      product: '',
      comment: 'тестова заявка & <script>',
      photos: [],
      turnstile: '',
    },
    over || {},
  );
}

function deleteTestLead_(id) {
  syncInbox_({ force: true });
  const loc = locateLead_(id);
  if (!loc) return;
  const f = loc.sh.getRange(loc.row, loc.sh.getName() === SH.EQUIP ? EC.photos : LC.photos).getFormula();
  const m = f.match(/folders\/([\w-]+)/);
  if (m)
    try {
      DriveApp.getFolderById(m[1]).setTrashed(true);
    } catch (e) {
      /* ignore */
    }
  loc.sh.deleteRow(loc.row);
}

// ---------- setup ----------

function testSetup_() {
  const ss = ss_();
  const before = ss
    .getSheets()
    .map(function (s) {
      return s.getName() + ':' + s.getLastRow();
    })
    .sort()
    .join('|');
  const leadsHeaders = sheet_(SH.LEADS).getRange(1, 1, 1, LEAD_COLS.length).getValues()[0].join('|');
  setup();
  setup();
  const after = ss
    .getSheets()
    .map(function (s) {
      return s.getName() + ':' + s.getLastRow();
    })
    .sort()
    .join('|');
  // «Журнал» росте від самого setup(), «Дашборд» перебудовується — їх не порівнюємо.
  const strip = function (s) {
    return s
      .split('|')
      .filter(function (x) {
        return x.indexOf(SH.LOG + ':') !== 0 && x.indexOf(SH.DASH + ':') !== 0;
      })
      .join('|');
  };
  eq_(strip(after), strip(before), 'Повторний setup() змінив кількість рядків/аркушів');
  eq_(
    sheet_(SH.LEADS).getRange(1, 1, 1, LEAD_COLS.length).getValues()[0].join('|'),
    leadsHeaders,
    'Заголовки «Заявок» змінились',
  );
  LEAD_COLS.forEach(function (c, i) {
    eq_(
      sheet_(SH.LEADS)
        .getRange(1, i + 1)
        .getValue(),
      c.h,
      'Заголовок ' + colLetter_(i + 1),
    );
  });
  [
    'LIST_GROUPS',
    'LIST_MANAGERS',
    'LIST_SOURCES',
    'LIST_STATUSES',
    'LIST_REASONS',
    'LIST_TYPES',
    'LIST_EQ_STATUSES',
    'WORK_OPEN_NOW',
  ].forEach(function (n) {
    assert_(ss.getRangeByName(n), 'Немає іменованого діапазону ' + n);
  });
  const dupes = {};
  sheet_(SH.DICT)
    .getRange(2, 10, DICT_LAST_ROW - 1, 1)
    .getValues()
    .forEach(function (r) {
      if (r[0]) {
        assert_(!dupes[r[0]], 'Дубль у довіднику джерел: ' + r[0]);
        dupes[r[0]] = 1;
      }
    });
}

// ---------- прайс ----------

function testPrices_() {
  const sh = sheet_(SH.PRICES);
  const g = getGroups_()[0].uk;
  const row = Math.max(sh.getLastRow() + 1, PRICE_HEADER_ROW + 1);
  const mk = function (o) {
    return PRICE_COLS.map(function (c) {
      return o[c.k] === undefined ? '' : o[c.k];
    });
  };
  sh.getRange(row, 1, 3, PRICE_COLS.length).setValues([
    mk({ price: 123, nameUk: 'ТЕСТ валідний', group: g, show: true, home: false, sort: 999 }),
    mk({ from: 50, to: 10, nameUk: 'ТЕСТ від>до', group: g, show: true, home: false, sort: 1000 }),
    mk({ nameUk: 'ТЕСТ без ціни', group: g, show: true, home: false, sort: 1001, noteUk: '' }),
  ]);
  try {
    const sync = priceSync_('test');
    assert_(sync.errors.length >= 2, 'Очікувались помилки перевірки для двох рядків');
    const p1 = getPrices_();
    eq_(p1.cached, false, 'Після зміни прайсу кеш мав бути скинутий');
    const ids = sh
      .getRange(row, PC.id, 3, 1)
      .getValues()
      .map(function (r) {
        return r[0];
      });
    ids.forEach(function (id) {
      assert_(/^p-\d{4}$/.test(id), 'ID не згенеровано: ' + id);
    });
    const item = p1.payload.items.filter(function (i) {
      return i.id === ids[0];
    })[0];
    assert_(item, 'Валідний рядок не потрапив у JSON');
    eq_(item.price, 123, 'price');
    eq_(item.priceFrom, null, 'priceFrom');
    eq_(item.group, getGroups_()[0].slug, 'group slug');
    assert_(
      !p1.payload.items.some(function (i) {
        return i.id === ids[1] || i.id === ids[2];
      }),
      'Невалідний рядок потрапив у JSON',
    );
    assert_(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/.test(p1.payload.updatedAt),
      'updatedAt не ISO з поясом: ' + p1.payload.updatedAt,
    );
    eq_(getPrices_().cached, true, 'Другий запит мав іти з кешу');

    // Зміна ціни → «Історія цін», «Ціни оновлено», ID не змінюється при перейменуванні.
    const histBefore = sheet_(SH.PRICE_HISTORY).getLastRow();
    sh.getRange(row, PC.price).setValue(130);
    sh.getRange(row, PC.nameUk).setValue('ТЕСТ валідний (перейменовано)');
    priceSync_('test');
    eq_(sh.getRange(row, PC.id).getValue(), ids[0], 'ID змінився після перейменування');
    const hs = sheet_(SH.PRICE_HISTORY);
    assert_(hs.getLastRow() > histBefore, 'Немає запису в «Історії цін»');
    const last = hs.getRange(hs.getLastRow(), 1, 1, HISTORY_COLS.length).getValues()[0];
    eq_(String(last[5]) + '→' + String(last[6]), '123→130', 'Було/стало');
    assert_(
      /^Ціни оновлено: \d{2}\.\d{2}\.\d{4} \d{2}:\d{2}$/.test(sh.getRange('A1').getValue()),
      '«Ціни оновлено» не оновлено',
    );
    eq_(getPrices_().cached, false, 'Кеш не скинуто після зміни');

    // Порядок/галочки не змінюють «Ціни оновлено».
    const stamp = prop_('PRICES_UPDATED_AT');
    Utilities.sleep(1100);
    sh.getRange(row, PC.sort).setValue(998);
    priceSync_('test');
    eq_(prop_('PRICES_UPDATED_AT'), stamp, '«Ціни оновлено» змінилось від зміни порядку');
  } finally {
    sh.deleteRows(row, 3);
    priceSync_('test');
  }
}

// ---------- заявки ----------

function testLead_() {
  ensureTestKey_();
  const created = [];
  try {
    // 1) Валідна з 2 фото
    const r1 = handleLead_(
      lead_({
        photos: [
          { name: '1.png', mime: 'image/png', data: TINY_PNG },
          { name: '2.png', mime: 'image/png', data: 'data:image/png;base64,' + TINY_PNG },
        ],
      }),
    );
    eq_(r1.ok, true, 'Валідна заявка');
    assert_(/^RK-\d{4}-\d{4}$/.test(r1.id), 'Формат номера: ' + r1.id);
    created.push(r1.id);
    const sh = sheet_(SH.LEADS);
    eq_(findRowsById_(sh, r1.id).length, 0, 'Сайт не пише в «Заявки» напряму');
    eq_(inboxRowsById_(r1.id).length, 1, 'Заявка у «Вхідних»');
    syncInbox_({ force: true });
    const row1 = findRowsById_(sh, r1.id)[0];
    assert_(row1 > 1, 'Після syncInbox_ заявки немає в «Заявках»');
    assert_(
      /HYPERLINK\(".*folders\//.test(sh.getRange(row1, LC.photos).getFormula()),
      'Немає посилання на папку фото',
    );
    eq_(sh.getRange(row1, LC.status).getValue(), 'Нова', 'Статус');
    eq_(sh.getRange(row1, LC.utm).getValue(), 'google / cpc / kabel', 'UTM');
    eq_(sh.getRange(row1, LC.group).getValue(), 'Прийом кабелю', 'Група');
    eq_(sh.getRange(row1, LC.weight).getValue(), 300, 'Вага');
    const msg = TG_STUB.calls.filter(function (c) {
      return c.method === 'sendMessage';
    })[0];
    assert_(
      msg &&
        msg.payload.text.indexOf('&lt;b&gt;Олег&lt;/b&gt;') >= 0 &&
        msg.payload.text.indexOf('<script>') < 0,
      'HTML не екрановано',
    );
    assert_(
      TG_STUB.calls.some(function (c) {
        return c.method === 'sendMediaGroup';
      }),
      'Немає альбому фото',
    );

    // 2) Без фото
    TG_STUB.calls = [];
    const r2 = handleLead_(lead_());
    eq_(r2.ok, true, 'Без фото');
    created.push(r2.id);
    syncInbox_({ force: true });
    eq_(
      sh.getRange(findRowsById_(sh, r2.id)[0], LC.photos).getFormula(),
      '',
      'Без фото — колонка «Фото» порожня',
    );
    assert_(
      !TG_STUB.calls.some(function (c) {
        return c.method === 'sendMediaGroup' || c.method === 'sendPhoto';
      }),
      'Зайве фото в Telegram',
    );

    // 3) Поганий телефон, ключ, файли
    eq_(handleLead_(lead_({ phone: '12345' })).error, 'phone', 'Поганий телефон');
    eq_(handleLead_(lead_({ key: 'wrong' })).error, 'key', 'Невірний ключ');
    eq_(
      handleLead_(lead_({ photos: [{ name: 'a.gif', mime: 'image/gif', data: TINY_PNG }] })).error,
      'files',
      'Недозволений тип файлу',
    );
    const six = [];
    for (let i = 0; i < 6; i++) six.push({ name: i + '.png', mime: 'image/png', data: TINY_PNG });
    eq_(handleLead_(lead_({ photos: six })).error, 'files', '6 фото');
    eq_(normalizePhone_('098 989 89 49'), '+380989898949', 'Нормалізація 0XX');
    eq_(normalizePhone_('+38 (098) 989-89-49'), '+380989898949', 'Нормалізація з дужками');

    // 4) Honeypot — успіх без запису
    const rowsBefore = sh.getLastRow();
    const hp = handleLead_(lead_({ hp: 'bot' }));
    eq_(hp.ok, true, 'Honeypot відповідає успіхом');
    eq_(sh.getLastRow(), rowsBefore, 'Honeypot записав рядок');

    // 5) Rate limit: 3 заявки ок, 4-та — rate
    const phone = randPhone_();
    for (let i = 0; i < 3; i++) {
      const r = handleLead_(lead_({ phone: phone }));
      eq_(r.ok, true, 'Rate ' + (i + 1));
      created.push(r.id);
    }
    eq_(handleLead_(lead_({ phone: phone })).error, 'rate', '4-та заявка за 10 хв');

    // 6) Telegram недоступний → ok:true + черга повтору
    TG_STUB.fail = true;
    const r6 = handleLead_(lead_());
    eq_(r6.ok, true, 'Заявка при недоступному Telegram');
    created.push(r6.id);
    assert_(
      jsonProp_('TG_QUEUE', []).some(function (x) {
        return x.id === r6.id;
      }),
      'Заявка не потрапила в чергу повтору',
    );
    TG_STUB.fail = false;
    retryTelegramQueue_();
    assert_(
      !jsonProp_('TG_QUEUE', []).some(function (x) {
        return x.id === r6.id;
      }),
      'Повтор не спрацював',
    );

    // 7) Обладнання → окремий аркуш, EQ-номер
    const r7 = handleLead_(lead_({ product: 'Кабелерізка КР-1', group: 'pryiom-kabeliu' }));
    assert_(/^EQ-\d{4}-\d{4}$/.test(r7.id), 'Обладнання: номер ' + r7.id);
    created.push(r7.id);
    syncInbox_({ force: true });
    const eq = locateLead_(r7.id);
    assert_(eq && eq.sh.getName() === SH.EQUIP, 'Обладнання: не на аркуші «Обладнання»');
    eq_(eq.sh.getRange(eq.row, EC.model).getValue(), 'Кабелерізка КР-1', 'Модель');

    // 8) Журнал не містить повних телефонів
    const logSh = sheet_(SH.LOG);
    const tail = logSh
      .getRange(Math.max(2, logSh.getLastRow() - 30), 4, Math.min(30, logSh.getLastRow() - 1), 1)
      .getValues()
      .join(' ');
    assert_(!/\+380\d{9}/.test(tail), 'У «Журналі» є повний телефон');
  } finally {
    created.forEach(deleteTestLead_);
    setJsonProp_(
      'TG_QUEUE',
      jsonProp_('TG_QUEUE', []).filter(function (x) {
        return created.indexOf(x.id) < 0;
      }),
    );
  }
}

// ---------- кнопки ----------

function testButtons_() {
  ensureTestKey_();
  const prevButtons = prop_('TG_BUTTONS');
  setProp_('TG_BUTTONS', 'true');
  const created = [];
  try {
    const a = handleLead_(lead_());
    created.push(a.id);
    const b = handleLead_(lead_());
    created.push(b.id);
    const base = Number(prop_('TG_OFFSET', '0')) + 1000;
    // Кнопки приймаються лише з групи менеджерів, а якщо в «Довідниках» є Telegram id — лише від менеджерів.
    if (!prop_('TG_CHAT_ID')) setProp_('TG_CHAT_ID', '-100');
    const chatId = prop_('TG_CHAT_ID');
    const mans = getManagers_().filter(function (m) {
      return m.tgId;
    });
    const u1 = mans[0] ? Number(mans[0].tgId) : 111,
      u2 = mans[1] ? Number(mans[1].tgId) : 222;
    const n1 = mans[0] ? mans[0].name : 'Тест1';
    const cq = function (uid, userId, name, data) {
      return {
        update_id: uid,
        callback_query: {
          id: 'cq' + uid,
          from: { id: userId, first_name: name },
          data: data,
          message: { chat: { id: chatId }, message_id: 77 },
        },
      };
    };
    TG_STUB.calls = [];
    eq_(processUpdate_(cq(base, u1, 'Тест1', 'take:' + a.id)), 'taken', '«Беру»');
    const loc = locateLead_(a.id);
    const l = leadFromRow_(loc.sh, loc.row);
    eq_(l.manager, n1, 'Відповідальний');
    eq_(l.status, "Зв'язались", 'Статус після «Беру»');
    assert_(l.taken instanceof Date, '«Взято в роботу» не заповнено');
    const edit = TG_STUB.calls.filter(function (c) {
      return c.method === 'editMessageText';
    })[0];
    assert_(
      edit && new RegExp('✅ Взяв ' + n1 + ' о \\d{2}:\\d{2} \\(за \\d+ хв\\)').test(edit.payload.text),
      'Повідомлення не відредаговано',
    );

    eq_(processUpdate_(cq(base, u1, 'Тест1', 'take:' + a.id)), 'duplicate', 'Дубль update_id');
    TG_STUB.calls = [];
    eq_(processUpdate_(cq(base + 1, 222, 'Тест2', 'take:' + a.id)), 'already', 'Повторне «Беру» іншим');
    const ans = TG_STUB.calls.filter(function (c) {
      return c.method === 'answerCallbackQuery';
    })[0];
    eq_(ans.payload.text, 'Вже взяв ' + n1, 'Відповідь «Вже взяв»');
    eq_(leadFromRow_(loc.sh, locateLead_(a.id).row).manager, n1, 'Відповідальний перезаписаний');

    eq_(processUpdate_(cq(base + 2, 222, 'Тест2', 'spam:' + b.id)), 'spam', '«Спам»');
    const lb = locateLead_(b.id);
    eq_(lb.sh.getRange(lb.row, LC.status).getValue(), 'Спам', 'Статус «Спам»');
    eq_(processUpdate_(cq(base + 3, 222, 'Тест2', 'take:RK-1999-9999')), 'not-found', 'Невідома заявка');
    eq_(processUpdate_(cq(base + 4, 222, 'Тест2', 'hack')), 'bad-data', 'Сміттєві дані');
  } finally {
    created.forEach(deleteTestLead_);
    setProp_('TG_BUTTONS', prevButtons || 'false');
  }
}
