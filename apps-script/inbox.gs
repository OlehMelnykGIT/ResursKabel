/**
 * inbox.gs — шлях заявки з сайту в «Заявки».
 *
 * 1) Сайт (handleLead_) кладе заявку окремим ключем у Script Properties (`IN_<номер>`, stashLead_). Записи з різними
 *    ключами не затирають один одного й не чекають на таблицю: у запиті сайту немає жодного запису в таблицю.
 *    (Одночасні appendRow у таблицю затирали рядки — 24.12 15:04, 9 із 17; під блокуванням — черга до 50 с, 24.12 15:20.)
 * 2) syncInboxLocked_() під блокуванням документа спершу переносить ці ключі пакетом у прихований аркуш «Вхідні»
 *    (разом із рядками «Нова заявка» в «Журнал»), і в тому ж запуску — у кінець «Заявок» / «Обладнання».
 *    Порядок — для швидкості: усі читання → усі записи → один flush() → перевірка → позначки → видалення ключів.
 *    Читання після запису змушує таблицю перерахуватись (секунди), тож між записами не читаємо.
 *    Ключ видаляється останнім: збій на будь-якому кроці виправляє наступний запуск.
 *
 * Коли: тригер minuteTick щохвилини; «Беру» на свіжу заявку; ?action=open; перед повтором Telegram; меню
 * «Ресурс Кабель → Оновити заявки зараз». Обидва кроки повторювані: заявка, що вже є далі, лише позначається.
 */

const INBOX_BATCH = 50; // заявок за один запуск
const INBOX_STUCK_MIN = 5; // «нова» довше — сповіщення
const INBOX_KEEP_DAYS = 30; // перенесені рядки старші — видаляються (dailyMaintenance)
const INBOX_TRIES = 3; // спроб перенести заявку з «помилкою»; далі — лише вручну з меню
const INBOX_RETRY_MIN = 10; // повтор «помилки» — не раніше ніж через стільки хвилин
const STASH_PREFIX = 'IN_'; // ключі Script Properties із заявками, що ще не у «Вхідних»
const INBOX_CACHE_KEYS = ['inbox_dirty', 'inbox_seen', 'inbox_retry_at'];
const MS_PREFIX = 'MS_'; // рядок «Нова заявка» з часом кроків — для «Журналу»
const QUEUE_WARN_N = 50; // ключів IN_ — попередження
const QUEUE_WARN_BYTES = 300 * 1024; // розмір Script Properties (межа Google — 500 КБ)
const INBOX_FULL_READ_S = 7200; // повне читання «Вхідних» без нових заявок — щогодини з minuteTick; це запас, якщо він не спрацював
const STASH_MAX = 8500; // байтів на значення (межа Google — 9 КБ)
// Поля заявки, що зберігаються в «Дані» (JSON). Байтів фото там немає — вони на Drive.
const INBOX_FIELDS = [
  'kind',
  'id',
  'source',
  'utm',
  'utmSource',
  'utmMedium',
  'typeLabel',
  'name',
  'phone',
  'company',
  'city',
  'groupSlug',
  'groupName',
  'weight',
  'pickup',
  'model',
  'comment',
  'pagePath',
  'page',
  'photoCount',
  'folderUrl',
  'smoke',
];

// ---------- Аркуш ----------

/** Створює/оновлює «Вхідні» (з setup()). Прихований, захищений попередженням, заголовок заморожено. */
function setupInbox_(ss) {
  const sh = ensureSheet_(ss, SH.INBOX);
  const n = INBOX_COLS.length;
  ensureHeaders_(sh, INBOX_COLS, 1);
  styleHeader_(sh, 1, n);
  const rows = Math.max(1, sh.getMaxRows() - 1);
  INBOX_COLS.forEach(function (c, i) {
    sh.setColumnWidth(i + 1, c.w);
    // № / Дані / Папка — текстом, щоб таблиця нічого не «розпізнала» як число чи дату
    const f = c.f || (c.k === 'id' || c.k === 'data' || c.k === 'folder' ? FMT.TEXT : '');
    if (f) sh.getRange(2, i + 1, rows, 1).setNumberFormat(f);
  });
  clearOwnProtections_(sh);
  sh.protect()
    .setDescription(PROT_PREFIX + ' «Вхідні» заповнює скрипт — не редагуйте (див. README)')
    .setWarningOnly(true);
  sh.setTabColor('#999999');
  sh.hideSheet();
  return sh;
}

/**
 * Аркуш «Вхідні»; якщо його ще немає (код оновили, а setup() не запускали) — створює найпростіший: заголовок і приховати.
 * Під КОРОТКИМ блокуванням скрипту, не документа: блокування документа тримає setup() (до хвилини), і запит сайту
 * чекав би на нього (24.12: 25 с, потім «не записано»). Оформлення доробить setup().
 */
function inboxSheet_() {
  const found = ss_().getSheetByName(SH.INBOX);
  if (found) return found;
  return withLock_(function () {
    let sh = ss_().getSheetByName(SH.INBOX);
    if (sh) return sh;
    sh = ss_().insertSheet(SH.INBOX);
    sh.getRange(1, 1, 1, INBOX_COLS.length).setValues([
      INBOX_COLS.map(function (c) {
        return c.h;
      }),
    ]);
    sh.setFrozenRows(1);
    sh.hideSheet();
    SpreadsheetApp.flush(); // до звільнення блокування: наступний бачить аркуш із заголовком
    console.warn('«Вхідні» створено із заявки — запустіть setup() для оформлення');
    return sh;
  }, 10000);
}

// ---------- Запис із сайту ----------

/** Рядок «Вхідних» для заявки. */
function inboxRow_(lead) {
  return [
    lead.created,
    lead.id,
    lead.kind,
    cellText_(JSON.stringify(inboxJson_(lead))),
    lead.folderUrl || '',
    lead.photoCount || 0,
    INBOX_NEW,
    '',
    '',
    '',
  ];
}

/** Дані заявки для «Вхідних» (JSON без байтів фото). */
function inboxJson_(lead) {
  const data = {};
  INBOX_FIELDS.forEach(function (k) {
    if (lead[k] !== undefined && lead[k] !== '' && lead[k] !== false) data[k] = lead[k];
  });
  data.created = lead.created.toISOString();
  return data;
}

/**
 * Кладе заявку в Script Properties окремим ключем і перевіряє, що вона там. Без блокування й без таблиці.
 * ms — час кроків для рядка «Нова заявка» в «Журналі» (його пише перенесення). Невдало двічі — виняток.
 */
function stashLead_(lead) {
  const data = inboxJson_(lead);
  let json = JSON.stringify(data);
  // Межа значення — 9 КБ: довгий коментар (кирилиця — 2 байти на літеру) скорочуємо, решта завжди коротка.
  while (Utilities.newBlob(json).getBytes().length > STASH_MAX && data.comment) {
    data.comment = data.comment.slice(0, Math.floor(data.comment.length * 0.8)) + '…';
    json = JSON.stringify(data);
  }
  const props = PropertiesService.getScriptProperties();
  const key = STASH_PREFIX + lead.id;
  let err = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      if (attempt > 1) Utilities.sleep(300);
      props.setProperty(key, json);
      if (props.getProperty(key) === json) return true;
      err = new Error('після запису ключа ' + key + ' немає');
    } catch (e) {
      err = e;
    }
    console.error('stashLead_ (спроба ' + attempt + '): ' + err);
  }
  throw err;
}

/** Скільки ключів черги: { inbox: IN_…, ms: MS_… }. Без таблиці. known — уже прочитані ключі. */
function stashKeys_(known) {
  const out = { inbox: 0, ms: 0 };
  (known || PropertiesService.getScriptProperties().getKeys()).forEach(function (k) {
    if (k.indexOf(STASH_PREFIX) === 0) out.inbox++;
    else if (k.indexOf(MS_PREFIX) === 0) out.ms++;
  });
  return out;
}

/**
 * Черга зі Script Properties — одним getProperties(). Нічого не пише. Викликати під блокуванням документа.
 * { items: [{key, id, row}] — нові рядки «Вхідних», drop — ключі до видалення, log — рядки «Журналу», last, bytes }.
 * Заявка, що вже є у «Вхідних» (попередній запуск упав до видалення ключа), лише знімається з черги.
 */
function readStash_(sh, lap) {
  const all = PropertiesService.getScriptProperties().getProperties();
  // Розмір сховища — для попередження (межа Google — 500 КБ на всі властивості)
  const out = {
    props: all,
    items: [],
    drop: [],
    log: [],
    bytes: Utilities.newBlob(JSON.stringify(all)).getBytes().length,
  };
  if (lap) lap('властивості');
  out.last = Math.max(1, sh.getLastRow());
  const keys = Object.keys(all).filter(function (k) {
    return k.indexOf(STASH_PREFIX) === 0;
  });
  const have = {};
  if (keys.length && out.last > 1)
    sh.getRange(2, IC.id, out.last - 1, 1)
      .getValues()
      .forEach(function (r) {
        have[String(r[0])] = true;
      });
  const fresh = [];
  keys.forEach(function (k) {
    let d;
    try {
      d = JSON.parse(all[k]);
    } catch (e) {
      log_('ERROR', 'Вхідні: черга', k + ': не вдалося прочитати — ключ лишено для перевірки');
      return;
    }
    if (have[d.id]) out.drop.push(k);
    else fresh.push({ key: k, d: d });
  });
  fresh.sort(function (a, b) {
    return String(a.d.created) < String(b.d.created) ? -1 : 1;
  });
  out.items = fresh.map(function (x) {
    const d = x.d;
    return {
      key: x.key,
      id: d.id,
      row: [
        new Date(d.created),
        d.id,
        d.kind,
        cellText_(JSON.stringify(d)),
        d.folderUrl || '',
        d.photoCount || 0,
        INBOX_NEW,
        '',
        '',
        '',
      ],
    };
  });
  // «Нова заявка» з часом кроків (MS_…)
  Object.keys(all).forEach(function (k) {
    if (k.indexOf(MS_PREFIX) !== 0) return;
    out.log.push([new Date(), 'INFO', 'Нова заявка', maskPhones_(all[k])]);
    out.drop.push(k);
  });
  return out;
}

/** Нові рядки «Вхідних» — одним setValues під останнім рядком. Без flush() і без читань після запису. */
function writeStash_(sh, stash) {
  if (!stash.items.length) return;
  const start = stash.last + 1,
    end = stash.last + stash.items.length;
  // setValues за межею аркуша — помилка (appendRow додавав рядки сам): додаємо із запасом, лише коли бракує
  if (sh.getMaxRows() < end) ensureMinRows_(sh, end + 100);
  sh.getRange(start, 1, stash.items.length, INBOX_COLS.length).setValues(
    stash.items.map(function (x) {
      return x.row;
    }),
  );
}

/** Після flush(): чи всі нові рядки справді у «Вхідних». Ні — виняток: ключі лишаються, наступний запуск повторить. */
function checkStash_(sh, stash) {
  if (!stash.items.length) return;
  const got = sh.getRange(stash.last + 1, IC.id, stash.items.length, 1).getValues();
  const lost = stash.items.filter(function (x, i) {
    return String(got[i][0]) !== x.id;
  });
  if (lost.length)
    throw new Error(
      'не записалось у «Вхідні»: ' +
        lost
          .map(function (x) {
            return x.id;
          })
          .join(', ') +
        ' — заявки лишились у черзі, наступний запуск повторить',
    );
}

/**
 * Видаляє перенесені ключі — по одному: setProperties(…, true) стер би заявки, що прийшли під час перенесення.
 * Викликати лише після checkStash_(). Повертає кількість.
 */
function dropStash_(stash) {
  const props = PropertiesService.getScriptProperties();
  const keys = stash.drop.concat(
    stash.items.map(function (x) {
      return x.key;
    }),
  );
  keys.forEach(function (k) {
    props.deleteProperty(k);
  });
  return keys.length;
}

/** Заявка з «Даних» рядка «Вхідних». */
function leadFromInbox_(json) {
  const d = JSON.parse(String(json).replace(/^'/, ''));
  INBOX_FIELDS.forEach(function (k) {
    if (d[k] === undefined) d[k] = k === 'pickup' || k === 'smoke' ? false : k === 'photoCount' ? 0 : '';
  });
  d.created = new Date(d.created);
  if (!(d.id && /^(RK|EQ)$/.test(d.kind) && !isNaN(d.created.getTime())))
    throw new Error('неповні дані заявки');
  return d;
}

// ---------- Перенесення ----------

/** Для тригера (щохвилини). */
function syncInbox() {
  syncInbox_();
}

/** Меню «Оновити заявки зараз». */
function syncInboxNow() {
  const r = syncInbox_({ force: true, retryAll: true });
  if (r.busy) return toast_('Таблиця зайнята іншим процесом — спробуйте за хвилину', 'Вхідні');
  toast_(
    'Перенесено: ' +
      r.moved +
      (r.errors.length ? '. З помилкою: ' + r.errors.length + ' (див. «Журнал» і «Вхідні»)' : '') +
      (r.left ? '. Ще чекають: ' + r.left : ''),
    'Вхідні',
  );
  return r;
}

/** Скільки спроб уже було (з «Помилка»: «спроба 2/3: …»). */
function inboxTries_(err) {
  const m = String(err || '').match(/^спроба (\d+)\//);
  return m ? Number(m[1]) : 0;
}

/**
 * Переносить нові заявки. opts.force — читати «Вхідні», навіть якщо нових заявок не було (позначки inbox_dirty).
 * Блокування зайняте понад 20 с — тихо виходить ({busy: true}): наступний запуск доробить.
 */
function syncInbox_(opts) {
  opts = opts || {};
  const t0 = Date.now();
  // minuteTick уже прочитав кеш і властивості (opts.snap) — порожній запуск не робить жодного запиту
  const seen = (opts.snap && opts.snap.cache) || CacheService.getScriptCache().getAll(INBOX_CACHE_KEYS) || {};
  const q = stashKeys_(opts.snap && Object.keys(opts.snap.props));
  if (q.inbox > QUEUE_WARN_N) queueAlert_('У черзі ' + q.inbox + ' заявок (понад ' + QUEUE_WARN_N + ')');
  // Порожній запуск — без таблиці. Повне читання «Вхідних» — раз на годину
  // (застряглі «нова»/«помилка» між тим тримають позначку inbox_dirty).
  // «помилка» чекає свого повтору (не раніше ніж через 10 хв) — до того аркуш не читаємо
  const retryAt = Number(seen.inbox_retry_at || 0);
  const retryDue = retryAt > 0 && Date.now() >= retryAt;
  if (!opts.force && !q.inbox && !q.ms && !retryDue && !seen.inbox_dirty && seen.inbox_seen)
    return { skipped: true, ms: { черга: Date.now() - t0 } };
  const res = withLock_(
    function () {
      return syncInboxLocked_(opts);
    },
    { timeout: 20000, flush: true, skipIfBusy: true },
  );
  if (res === LOCK_BUSY) return { busy: true };
  if (res.bytes > QUEUE_WARN_BYTES)
    queueAlert_('Script Properties займають ' + Math.round(res.bytes / 1024) + ' КБ (межа Google — 500 КБ)');
  inboxAlerts_(res);
  res.ms.разом = Date.now() - t0;
  return res;
}

/** Одне попередження про переповнену чергу на 6 годин. */
function queueAlert_(text) {
  const cache = CacheService.getScriptCache();
  if (cache.get('queue_alert')) return;
  cache.put('queue_alert', '1', 21600);
  log_('WARN', 'Черга заявок', text);
  try {
    tgApi_('sendMessage', {
      chat_id: prop_('TG_CHAT_ID'),
      text:
        '⚠️ ' +
        text +
        '. Заявки не губляться, але перенесення в таблицю не встигає — перевірте «Виконання» Apps Script і «Журнал».',
    });
  } catch (e) {
    /* уже в «Журналі» */
  }
}

/**
 * Саме перенесення. Викликати під withLock_(…, { flush: true }).
 * opts.retryAll — повторити й заявки, для яких спроби вичерпано (меню «Оновити заявки зараз»).
 * Повертає { moved, already, dups, errors: [{id, error}], stuck: [{id, text}], left } — сповіщення надсилає inboxAlerts_().
 */
function syncInboxLocked_(opts) {
  opts = opts || {};
  const out = { moved: 0, already: 0, dups: 0, errors: [], stuck: [], left: 0, ms: {} };
  let t = Date.now();
  const lap = function (k) {
    out.ms[k] = Date.now() - t;
    t = Date.now();
  };
  const cache = CacheService.getScriptCache();
  // Знімаємо позначку до читання: заявка, що прийде після читання, поставить її знову.
  cache.remove('inbox_dirty');
  cache.put('inbox_seen', '1', INBOX_FULL_READ_S);
  const q = stashKeys_();
  const sh = q.inbox ? inboxSheet_() : ss_().getSheetByName(SH.INBOX);
  if (!sh) return out;
  lap('аркуш');
  const stash = readStash_(sh, lap);
  out.queued = stash.items.length;
  out.bytes = stash.bytes;
  const last = stash.last;
  // Рядки до INBOX_FROM усі перенесені — не читаємо їх щоразу.
  let from = Math.max(2, Number(stash.props.INBOX_FROM || 2) || 2);
  if (from > last + 1) from = 2; // рядки видалили вручну — читаємо все заново (повтор безпечний)
  // Рядки аркуша від INBOX_FROM і одразу за ними — нові з черги (їх ще не записано; рядок аркуша = from + індекс)
  const vals = (
    from > last ? [] : sh.getRange(from, 1, last - from + 1, INBOX_COLS.length).getValues()
  ).concat(
    stash.items.map(function (x) {
      return x.row;
    }),
  );
  lap('читання «Вхідних»');
  const st = vals.map(function (r) {
    return [r[IC.state - 1], r[IC.movedAt - 1], r[IC.row - 1], r[IC.error - 1]];
  });
  const touched = [];
  // «Перенесено» (H): для «перенесено» — коли перенесено, для «помилка» — час останньої спроби (від нього — 10 хв до повтору)
  const mark = function (i, state, row, error) {
    st[i] = [
      state,
      state === INBOX_DONE || state === INBOX_ERR ? new Date(Date.now()) : '',
      row || '',
      error ? String(error).slice(0, 500) : '',
    ];
    touched.push(i);
  };
  // Помилка: лічильник спроб у «Помилка» («спроба 2/3: …»); після INBOX_TRIES автоматично не повторюємо.
  const fail = function (i, id, msg) {
    const n = (opts.retryAll ? 0 : inboxTries_(vals[i][IC.error - 1])) + 1;
    mark(
      i,
      INBOX_ERR,
      '',
      'спроба ' +
        n +
        '/' +
        INBOX_TRIES +
        ': ' +
        msg +
        (n >= INBOX_TRIES ? ' — більше не переношу; меню «Оновити заявки зараз» спробує ще раз' : ''),
    );
    out.errors.push({ id: id, error: msg });
  };

  // Кандидати: «нова» і «помилка» (перенесення повторюване, тож повтор після помилки безпечний), найстаріші першими
  const todo = [];
  const firstOf = {}; // номер → індекс першого рядка з ним у цьому запуску
  const dups = [];
  vals.forEach(function (r, i) {
    const s = String(r[IC.state - 1]);
    if (s !== INBOX_NEW && s !== INBOX_ERR) return;
    if (s === INBOX_ERR && !opts.retryAll) {
      if (inboxTries_(r[IC.error - 1]) >= INBOX_TRIES) return;
      const at = r[IC.movedAt - 1];
      if (at instanceof Date && Date.now() - at.getTime() < INBOX_RETRY_MIN * 60000) return; // ще рано
    }
    // Той самий номер ще раз (повторний appendRow після помилки, яка насправді записала рядок) — не переносимо
    const id = String(r[IC.id - 1]);
    if (id && firstOf[id] !== undefined) return dups.push({ i: i, first: firstOf[id] });
    if (todo.length >= INBOX_BATCH) return out.left++;
    let lead;
    try {
      lead = leadFromInbox_(r[IC.data - 1]);
    } catch (e) {
      fail(i, id, 'не вдалося прочитати «Дані»: ' + e.message);
      return;
    }
    firstOf[id] = i;
    todo.push({ i: i, lead: lead });
  });

  // Куди писати — з'ясовуємо до першого запису
  const plans = [];
  const failBatch = function (p, e) {
    p.batch.forEach(function (x) {
      fail(x.i, x.lead.id, 'запис у «' + p.name + '»: ' + e.message);
    });
  };
  [
    ['RK', SH.LEADS, LEAD_COLS],
    ['EQ', SH.EQUIP, EQ_COLS],
  ].forEach(function (t) {
    const items = todo.filter(function (x) {
      return x.lead.kind === t[0];
    });
    if (!items.length) return;
    const target = sheet_(t[1]);
    const where = idRows_(target);
    const batch = [];
    items.forEach(function (x) {
      const rows = where[x.lead.id];
      if (rows) {
        // Уже перенесена (наприклад, попередній запуск упав до позначок) — лише позначити
        if (rows.length > 1)
          log_('WARN', 'Вхідні', x.lead.id + ': у «' + t[1] + '» кілька рядків — ' + rows.join(', '));
        mark(x.i, INBOX_DONE, rows[0]);
        out.already++;
      } else batch.push(x);
    });
    if (!batch.length) return;
    const plan = { name: t[1], sheet: target, cols: t[2], batch: batch, start: 0 };
    try {
      plan.start = freeBlock_(target, t[2], batch.length);
      plans.push(plan);
    } catch (e) {
      failBatch(plan, e);
    }
  });
  lap('читання «Заявок»');

  // Записи поспіль: «Вхідні» → «Журнал» → «Заявки». flush() — у writeLeadBatch_ (один на всі записи вище)
  const logAt = stash.log.length ? logStart_(stash.log.length) : 0;
  writeStash_(sh, stash);
  lap('запис у «Вхідні»');
  logRows_(stash.log, logAt);
  lap('«Журнал»');
  const written = plans.filter(function (p) {
    try {
      writeLeadBatch_(
        p.sheet,
        p.cols,
        p.batch.map(function (x) {
          return x.lead;
        }),
        p.start,
      );
      return true;
    } catch (e) {
      failBatch(p, e);
      return false;
    }
  });
  if (!plans.length && (stash.items.length || stash.log.length)) SpreadsheetApp.flush();
  lap('запис у «Заявки» + перерахунок');

  checkStash_(sh, stash); // ні — виняток: позначок не ставимо, ключів не видаляємо
  written.forEach(function (p) {
    let got;
    try {
      got = p.sheet.getRange(p.start, 1, p.batch.length, 1).getValues();
    } catch (e) {
      return failBatch(p, e);
    }
    p.batch.forEach(function (x, k) {
      if (String(got[k][0]) === x.lead.id) {
        mark(x.i, INBOX_DONE, p.start + k);
        out.moved++;
      } else {
        fail(
          x.i,
          x.lead.id,
          'після запису в рядку ' + (p.start + k) + ' «' + p.name + '» інший номер: «' + got[k][0] + '»',
        );
      }
    });
  });
  lap('перевірка');
  dups.forEach(function (d) {
    mark(d.i, INBOX_DONE, st[d.first][2], 'дубль у «Вхідних» (перший — рядок ' + (from + d.first) + ')');
    out.dups++;
  });
  if (dups.length)
    log_(
      'WARN',
      'Вхідні: дубль',
      dups
        .map(function (d) {
          return String(vals[d.i][IC.id - 1]) + ' (рядок ' + (from + d.i) + ')';
        })
        .join(', ') + ' — перенесено один раз',
    );

  // Позначки — одним setValues на колонки стану (G–J) від першого до останнього зміненого рядка.
  if (touched.length) {
    const lo = Math.min.apply(null, touched),
      hi = Math.max.apply(null, touched);
    sh.getRange(from + lo, IC.state, hi - lo + 1, 4).setValues(st.slice(lo, hi + 1));
    SpreadsheetApp.flush(); // до видалення ключів
  }
  lap('позначки + перерахунок');
  // Наступний запуск читає з першого неперенесеного рядка.
  let k = 0;
  while (k < st.length && st[k][0] === INBOX_DONE) k++;
  if (String(from + k) !== stash.props.INBOX_FROM) setProp_('INBOX_FROM', from + k);
  lap('INBOX_FROM');

  // Завислі: «нова» понад 5 хв або «помилка» після всіх спроб — одне сповіщення на заявку.
  let alerted = [];
  try {
    alerted = JSON.parse(stash.props.INBOX_ALERTED || '[]');
  } catch (e) {
    /* зіпсований список — почнемо новий */
  }
  const now = Date.now();
  vals.forEach(function (r, i) {
    const id = String(r[IC.id - 1]);
    if (!id || alerted.indexOf(id) >= 0) return;
    const s = st[i][0];
    const at = r[IC.received - 1] instanceof Date ? r[IC.received - 1] : null;
    let text = '';
    if (s === INBOX_ERR && inboxTries_(st[i][3]) >= INBOX_TRIES) text = 'помилка перенесення: ' + st[i][3];
    else if (s === INBOX_NEW && at && now - at.getTime() > INBOX_STUCK_MIN * 60000)
      text =
        'чекає з ' + fmtDate_(at, 'dd.MM HH:mm') + ' (' + Math.round((now - at.getTime()) / 60000) + ' хв)';
    if (!text) return;
    alerted.push(id);
    out.stuck.push({ id: id, text: text });
    log_(
      'ERROR',
      'Вхідні: заявка не в «Заявках»',
      id + ' — ' + text + ' (рядок «Вхідних» ' + (from + i) + ')',
    );
  });
  if (out.stuck.length) setJsonProp_('INBOX_ALERTED', alerted.slice(-300));
  // Лишилась робота (понад 50, «нова», «помилка» з невичерпаними спробами) — наступний запуск читає аркуш,
  // не чекаючи години.
  if (
    out.left ||
    st.some(function (x) {
      return x[0] === INBOX_NEW;
    })
  )
    cache.put('inbox_dirty', '1', 600);
  // Найближчий повтор «помилки» з невичерпаними спробами — тоді й перечитаємо аркуш, не щохвилини.
  let next = 0;
  st.forEach(function (x) {
    if (x[0] !== INBOX_ERR || inboxTries_(x[3]) >= INBOX_TRIES) return;
    const due = (x[1] instanceof Date ? x[1].getTime() : Date.now()) + INBOX_RETRY_MIN * 60000;
    if (!next || due < next) next = due;
  });
  if (next) cache.put('inbox_retry_at', String(next), 21600);
  else cache.remove('inbox_retry_at');
  if (out.moved) remindBy_(now + REMIND_AFTER_MIN * 60000);
  lap('завислі');
  const dropped = dropStash_(stash);
  lap('видалення ключів (' + dropped + ')');
  if (out.moved || out.errors.length)
    console.log('syncInbox: перенесено ' + out.moved + ', помилок ' + out.errors.length);
  return out;
}

/** Сповіщення в групу про завислі заявки (поза блокуванням — мережа). */
function inboxAlerts_(res) {
  (res && res.stuck ? res.stuck : []).forEach(function (s) {
    try {
      tgApi_('sendMessage', {
        chat_id: prop_('TG_CHAT_ID'),
        text:
          '⚠️ Заявка ' +
          s.id +
          ' ще не в таблиці: ' +
          s.text +
          '.\nДані заявки є в повідомленні вище. Меню таблиці «Ресурс Кабель → Оновити заявки зараз»; ' +
          'якщо не допоможе — аркуш «Вхідні», колонка «Помилка».',
      });
    } catch (e) {
      /* помилка вже в «Журналі» */
    }
  });
}

/** {id: [рядки]} за колонкою A аркуша — одне читання замість пошуку для кожної заявки. */
function idRows_(sh) {
  const m = {};
  const last = sh.getLastRow();
  if (last < 2) return m;
  sh.getRange(2, 1, last - 1, 1)
    .getValues()
    .forEach(function (r, i) {
      const id = String(r[0]);
      if (id) (m[id] = m[id] || []).push(i + 2);
    });
  return m;
}

/** Значення рядка «Заявок»/«Обладнання» для заявки. Значення від клієнта — через cellText_ (не формули). */
function leadRowValues_(lead, cols) {
  const v = {
    id: lead.id,
    created: lead.created,
    source: lead.source,
    utm: cellText_(lead.utm),
    type: lead.typeLabel,
    name: cellText_(lead.name),
    phone: lead.phone,
    company: cellText_(lead.company),
    city: cellText_(lead.city),
    group: lead.groupName,
    weight: lead.weight,
    pickup: lead.pickup === true,
    photos: '',
    status: lead.smoke ? 'Спам' : 'Нова',
    comment: cellText_(lead.comment),
    page: cellText_(lead.page),
    modified: lead.created,
    model: cellText_(lead.model),
  };
  return cols.map(function (c) {
    return v[c.k] === undefined ? '' : v[c.k];
  });
}

/**
 * Пише пакет заявок у рядки від start (його заздалегідь дає freeBlock_) і робить flush(). Без читань: перед викликом
 * уже є незавершені записи у «Вхідні» і «Журнал», а читання змусило б таблицю перерахуватись зайвий раз.
 * «Час відповіді» (Q у «Заявках») — ARRAYFORMULA із заголовка: будь-яке значення там дає #REF!, тож Q пропускаємо.
 * Повертає номер першого рядка.
 */
function writeLeadBatch_(sh, cols, leads, start) {
  const isEq = cols === EQ_COLS;
  const rows = leads.map(function (l) {
    return leadRowValues_(l, cols);
  });
  const q = isEq ? -1 : LC.respMin - 1;
  if (q < 0) sh.getRange(start, 1, rows.length, cols.length).setValues(rows);
  else {
    sh.getRange(start, 1, rows.length, q).setValues(
      rows.map(function (r) {
        return r.slice(0, q);
      }),
    );
    sh.getRange(start, q + 2, rows.length, cols.length - q - 1).setValues(
      rows.map(function (r) {
        return r.slice(q + 1);
      }),
    );
  }
  leads.forEach(function (l, k) {
    if (l.folderUrl)
      sh.getRange(start + k, isEq ? EC.photos : LC.photos).setFormula(
        lf_('=HYPERLINK("' + l.folderUrl + '","📁 ' + l.photoCount + ' фото")'),
      );
  });
  SpreadsheetApp.flush();
  return start;
}

/** Перший рядок, з якого вільні n рядків поспіль (рядки з даними, навіть без номера, не затираємо). */
function freeBlock_(sh, cols, n) {
  let r = firstFreeRow_(sh, cols);
  for (let guard = 0; guard < 100; guard++) {
    if (r + n - 1 > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), r + n - 1 - sh.getMaxRows() + 500);
    const vals = sh.getRange(r, 1, n, cols.length).getValues();
    let busy = -1;
    vals.forEach(function (v, i) {
      if (rowHasData_(v, cols)) busy = i;
    });
    if (busy < 0) return r;
    r += busy + 1;
  }
  throw new Error('не знайдено ' + n + ' вільних рядків поспіль');
}

// ---------- Обслуговування ----------

/** Щодня: видаляє зверху перенесені рядки, старші за 30 днів (персональні дані не лежать вічно). */
function cleanupInbox_() {
  const sh = ss_().getSheetByName(SH.INBOX);
  if (!sh || sh.getLastRow() < 2) return 0;
  return withLock_(
    function () {
      const last = sh.getLastRow();
      const vals = sh.getRange(2, 1, last - 1, INBOX_COLS.length).getValues();
      const cutoff = Date.now() - INBOX_KEEP_DAYS * 86400000;
      let n = 0;
      while (
        n < vals.length &&
        vals[n][IC.state - 1] === INBOX_DONE &&
        vals[n][IC.received - 1] instanceof Date &&
        vals[n][IC.received - 1].getTime() < cutoff
      )
        n++;
      // Останній рядок не видаляємо: інакше appendRow почне з рядка 2 і INBOX_FROM розійдеться.
      if (n >= vals.length) n = vals.length - 1;
      if (n > 0) {
        sh.deleteRows(2, n);
        setProp_('INBOX_FROM', Math.max(2, (Number(prop_('INBOX_FROM', '2')) || 2) - n));
      }
      return n;
    },
    { timeout: 30000, flush: true },
  );
}

/** Рядки «Вхідних» з цим номером (колонка B): [{row, state, data}]. */
function inboxRowsById_(id) {
  const sh = ss_().getSheetByName(SH.INBOX);
  if (!sh || !id || sh.getLastRow() < 2) return [];
  return sh
    .getRange(2, IC.id, sh.getLastRow() - 1, 1)
    .createTextFinder(String(id))
    .matchEntireCell(true)
    .findAll()
    .map(function (c) {
      const r = sh.getRange(c.getRow(), 1, 1, INBOX_COLS.length).getValues()[0];
      return { row: c.getRow(), state: String(r[IC.state - 1]), data: String(r[IC.data - 1]) };
    });
}
