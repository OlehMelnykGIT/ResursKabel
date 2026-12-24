/**
 * prices.gs — прайс: перевірка рядків, ID, «Ціни оновлено», історія цін,
 * JSON для сайту (з кешем), імпорт початкових даних, перезбірка сайту.
 */

const PRICES_CACHE_KEY = 'prices_v1';
const PRICE_FIELDS = [
  ['price', 'Ціна'],
  ['from', 'Від'],
  ['to', 'До'],
];

function priceFirstRow_() {
  return PRICE_HEADER_ROW + 1;
}

/** Усі рядки прайсу (непорожні) як об'єкти з _row. */
function readPriceRows_() {
  const sh = sheet_(SH.PRICES);
  const first = priceFirstRow_(),
    last = sh.getLastRow();
  if (last < first) return [];
  const vals = sh.getRange(first, 1, last - first + 1, PRICE_COLS.length).getValues();
  const out = [];
  vals.forEach(function (r, i) {
    if (
      r.every(function (v) {
        return v === '' || v === false;
      })
    )
      return;
    const o = { _row: first + i };
    PRICE_COLS.forEach(function (c, j) {
      o[c.k] = r[j];
    });
    out.push(o);
  });
  return out;
}

/** Перевірка рядка прайсу. Повертає '' або текст помилки. */
function validatePriceRow_(r, groupNames) {
  if (!str_(r.nameUk)) return 'немає назви (UK)';
  if (!str_(r.group) || groupNames.indexOf(str_(r.group)) < 0) return 'група не з «Довідників»';
  const price = num_(r.price),
    from = num_(r.from),
    to = num_(r.to);
  if (r.price !== '' && !(price > 0)) return '«Ціна» має бути числом більше 0';
  if (r.from !== '' && !(from > 0)) return '«Від» має бути числом більше 0';
  if (r.to !== '' && !(to > 0)) return '«До» має бути числом більше 0';
  if (r.id && !/^[a-z0-9-]+$/.test(String(r.id))) return 'ID має бути латиницею (a-z, 0-9, дефіс)';
  if (from !== null && to !== null && from > to) return '«Від» більше за «До»';
  // «Від» без «До» (або навпаки) сайт показує як «від 80» / «до 200» — теж допустимо.
  const hasRange = from !== null || to !== null;
  if (price === null && !hasRange && !str_(r.noteUk)) return 'потрібна «Ціна», або «Від–До», або «Примітка»';
  return '';
}

/** Ставить ID новим рядкам (p-0001…). ID ніколи не змінюється. */
function assignPriceIds_(rows) {
  const sh = sheet_(SH.PRICES);
  let max = 0;
  rows.forEach(function (r) {
    const m = String(r.id).match(/^p-(\d+)$/);
    if (m) max = Math.max(max, Number(m[1]));
  });
  rows.forEach(function (r) {
    if (!r.id && str_(r.nameUk)) {
      max++;
      r.id = 'p-' + ('000' + max).slice(-4);
      sh.getRange(r._row, PC.id).setValue(r.id);
    }
  });
}

function fmtPriceVal_(v) {
  const n = num_(v);
  return n === null ? (v === '' ? '—' : String(v)) : String(n);
}

/**
 * Синхронізація після зміни прайсу: ID, історія цін, «Ціни оновлено»,
 * журнал помилок, скидання кешу, відкладена перезбірка сайту.
 */
function priceSync_(who) {
  return withLock_(
    function () {
      const rows = readPriceRows_();
      assignPriceIds_(rows);
      const snap = storeGet_('PRICE_SNAPSHOT', null);
      const now = new Date();
      const hist = [];
      const newSnap = {};
      rows.forEach(function (r) {
        if (!r.id) return;
        const cur = [fmtPriceVal_(r.price), fmtPriceVal_(r.from), fmtPriceVal_(r.to)];
        newSnap[r.id] = cur;
        if (!snap) return; // перший запуск — лише знімок
        const old = snap[r.id] || ['—', '—', '—'];
        PRICE_FIELDS.forEach(function (f, i) {
          if (old[i] !== cur[i])
            hist.push([now, who || 'невідомо', r.id, str_(r.nameUk), f[1], old[i], cur[i]]);
        });
      });
      if (snap)
        Object.keys(snap).forEach(function (id) {
          if (!newSnap[id])
            hist.push([now, who || 'невідомо', id, '(рядок видалено)', 'Ціна', snap[id][0], '—']);
        });
      if (hist.length) {
        const hs = sheet_(SH.PRICE_HISTORY);
        hs.getRange(hs.getLastRow() + 1, 1, hist.length, HISTORY_COLS.length).setValues(hist);
        setProp_('PRICES_UPDATED_AT', now.getTime());
        sheet_(SH.PRICES)
          .getRange('A1')
          .setValue('Ціни оновлено: ' + fmtDate_(now, 'dd.MM.yyyy HH:mm'));
      }
      storeSet_('PRICE_SNAPSHOT', newSnap);

      // Помилки перевірки → «Журнал» (лише коли список змінився).
      const groupNames = getGroups_().map(function (g) {
        return g.uk;
      });
      const errors = rows
        .map(function (r) {
          const e = validatePriceRow_(r, groupNames);
          return e ? 'рядок ' + r._row + ' (' + (r.id || 'без ID') + ' ' + str_(r.nameUk) + '): ' + e : '';
        })
        .filter(String);
      const errKey = Utilities.base64Encode(
        Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, errors.join('|'), Utilities.Charset.UTF_8),
      );
      if (errKey !== prop_('PRICE_ERRORS_HASH')) {
        setProp_('PRICE_ERRORS_HASH', errKey);
        if (errors.length) log_('WARN', 'Прайс: рядки з помилками не йдуть на сайт', errors.join('\n'));
        else log_('INFO', 'Прайс', 'Помилок перевірки немає');
      }
      // Перший запуск без дати оновлення — ставимо її зараз (інакше сайт щоразу писав би «сьогодні»).
      if (!prop_('PRICES_UPDATED_AT') && rows.length) setProp_('PRICES_UPDATED_AT', now.getTime());
      setProp_('PRICE_SIGNATURE', pricesSignature_());
      warmPricesCache_();
      markDeployPending_();
      return { changes: hist.length, errors: errors };
    },
    { flush: true },
  );
}

/** Ручний запуск із меню. */
function syncPricesNow() {
  const r = priceSync_(editorEmail_(null));
  toast_(
    'Змін цін: ' +
      r.changes +
      '. Рядків з помилками: ' +
      r.errors.length +
      (r.errors.length ? ' (див. «Журнал»)' : ''),
  );
}

/** Обробка редагування аркуша «Прайс» (з onEditInstalled). */
function onEditPrices_(e, sh) {
  if (e.range.getLastRow() <= PRICE_HEADER_ROW) return;
  priceSync_(editorEmail_(e));
}

/** Дані для сайту. */
function buildPricesPayload_() {
  const groups = getGroups_();
  const byName = {};
  groups.forEach(function (g) {
    byName[g.uk] = g;
  });
  const groupNames = groups.map(function (g) {
    return g.uk;
  });
  const items = [];
  readPriceRows_().forEach(function (r, i) {
    if (r.show !== true || !r.id) return;
    if (validatePriceRow_(r, groupNames)) return;
    const g = byName[str_(r.group)];
    const price = num_(r.price),
      from = num_(r.from),
      to = num_(r.to);
    items.push({
      id: String(r.id),
      group: g.slug,
      name: { uk: str_(r.nameUk), ru: str_(r.nameRu) || str_(r.nameUk) },
      price: price,
      priceFrom: price === null ? from : null,
      priceTo: price === null ? to : null,
      note: { uk: str_(r.noteUk), ru: str_(r.noteRu) || str_(r.noteUk) },
      sort: num_(r.sort) !== null ? num_(r.sort) : i + 1,
      home: r.home === true,
      card: r.card === true, // розширення контракту: «На картці» (див. TODO.md)
    });
  });
  // Порядок: групи як у «Довідниках», усередині групи — «Порядок» (стабільний diff content/prices.json)
  const gOrder = {};
  groups.forEach(function (g, i) {
    gOrder[g.slug] = g.sort * 1000 + i;
  });
  items.sort(function (a, b) {
    return gOrder[a.group] - gOrder[b.group] || a.sort - b.sort;
  });
  // Дата оновлення — лише справжня: властивість або останній запис «Історії цін»; ніколи не «зараз».
  let updated = Number(prop_('PRICES_UPDATED_AT', '0'));
  if (!updated) {
    const hs = ss_().getSheetByName(SH.PRICE_HISTORY);
    const last = hs && hs.getLastRow() > 1 ? hs.getRange(hs.getLastRow(), 1).getValue() : null;
    updated = last instanceof Date ? last.getTime() : Date.UTC(2000, 0, 1);
  }
  return {
    ok: true,
    updatedAt: isoKyiv_(new Date(updated)),
    groups: groups.map(function (g) {
      return { slug: g.slug, name: { uk: g.uk, ru: g.ru }, sort: g.sort };
    }),
    items: items,
  };
}

/** З кешем на 5 хв. Повертає {payload, cached}. */
function getPrices_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get(PRICES_CACHE_KEY);
  if (hit) return { payload: JSON.parse(hit), cached: true };
  return { payload: warmPricesCache_(), cached: false };
}

/**
 * Будує JSON прайсу й кладе в кеш на 6 год (максимум CacheService). Викликається після кожної зміни прайсу
 * і з tickJobs_(), тож відвідувач сайту майже ніколи не чекає на побудову (6–7 с без кешу).
 */
function warmPricesCache_() {
  const payload = buildPricesPayload_();
  const s = JSON.stringify(payload);
  if (s.length < 95000) CacheService.getScriptCache().put(PRICES_CACHE_KEY, s, 21600);
  return payload;
}

/** Підпис стовпців цін (ID, Ціна, Від, До, Примітка) — щоб помітити зміни, яких не побачив onEdit. */
function pricesSignature_() {
  const rows = readPriceRows_().map(function (r) {
    return [r.id, r.price, r.from, r.to, r.noteUk, r.show].join('|');
  });
  return Utilities.base64Encode(
    Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, rows.join('\n'), Utilities.Charset.UTF_8),
  );
}

/** З tickJobs_(): якщо ціни змінились без onEdit (напр., із застосунку на телефоні), синхронізуємо; кеш тримаємо теплим. */
function checkPricesChanged_() {
  const sig = pricesSignature_();
  const old = prop_('PRICE_SIGNATURE');
  if (old && sig !== old) {
    priceSync_('невідомо (зміну помічено перевіркою кожні 5 хв)');
    return true;
  }
  if (!old) setProp_('PRICE_SIGNATURE', sig);
  if (!CacheService.getScriptCache().get(PRICES_CACHE_KEY)) warmPricesCache_();
  return false;
}

// ---------- Перезбірка сайту (Vercel Deploy Hook) ----------

function markDeployPending_() {
  setProp_('DEPLOY_PENDING', '1');
  setProp_('PRICE_EDIT_AT', Date.now());
}

/**
 * Викликається з tickJobs_() кожні ~5 хв: якщо прайс змінювали, з останньої правки минуло ≥ 2 хв
 * (щоб зібрати серію правок) і з останньої перезбірки ≥ 15 хв — викликаємо хук один раз.
 */
function maybeDeploy_(force) {
  if (!force && prop_('DEPLOY_PENDING') !== '1') return false;
  if (!featureOn_('Перезбірка сайту') && !force) return false;
  const hook = prop_('VERCEL_DEPLOY_HOOK');
  if (!hook) {
    props_().deleteProperty('DEPLOY_PENDING');
    return false;
  }
  const now = Date.now();
  if (!force && now - Number(prop_('PRICE_EDIT_AT', '0')) < 2 * 60000) return false;
  if (!force && now - Number(prop_('LAST_DEPLOY_AT', '0')) < 15 * 60000) return false;
  if (isTestEnv_()) {
    log_('INFO', 'Перезбірка сайту (test)', 'пропущено в ENV=test');
    props_().deleteProperty('DEPLOY_PENDING');
    return true;
  }
  const res = UrlFetchApp.fetch(hook, { method: 'post', muteHttpExceptions: true });
  const code = res.getResponseCode();
  if (code >= 200 && code < 300) {
    props_().deleteProperty('DEPLOY_PENDING');
    setProp_('LAST_DEPLOY_AT', now);
    log_('INFO', 'Перезбірка сайту', 'Vercel Deploy Hook: ' + code);
    return true;
  }
  log_(
    'ERROR',
    'Перезбірка сайту',
    'Vercel Deploy Hook відповів ' + code + ': ' + res.getContentText().slice(0, 300),
  );
  return false;
}

function deployNow() {
  const ok = maybeDeploy_(true);
  toast_(ok ? 'Запит на перезбірку надіслано' : 'Не вдалося (див. «Журнал» і VERCEL_DEPLOY_HOOK)');
}

// ---------- Імпорт початкового прайсу ----------

/**
 * Імпорт із prices-initial.csv. Джерело (перше знайдене):
 *  1) аркуш «Імпорт» (Файл → Імпортувати → «Вставити нові аркуші», потім перейменувати на «Імпорт»);
 *  2) файл prices-initial.csv на вашому Google Drive.
 * Колонки CSV: id,group,name_uk,name_ru,price,price_from,price_to,note_uk,note_ru,show,home,card,sort
 * (приймаються й українські назви старого формату: група, назва_uk, ціна_від, показувати, на_головну, на_картці, порядок…)
 * Імпортує лише якщо прайс порожній (повторний запуск нічого не дублює).
 */
function importPrices() {
  let table = null,
    source = '';
  const imp = ss_().getSheetByName('Імпорт');
  if (imp && imp.getLastRow() > 1) {
    table = imp.getDataRange().getDisplayValues();
    source = 'аркуш «Імпорт»';
  }
  if (!table) {
    const it = DriveApp.getFilesByName('prices-initial.csv');
    if (it.hasNext()) {
      table = Utilities.parseCsv(it.next().getBlob().getDataAsString('UTF-8'));
      source = 'Drive: prices-initial.csv';
    }
  }
  if (!table)
    return alert_(
      'Не знайдено ні аркуша «Імпорт», ні файлу prices-initial.csv на Drive. Див. README, крок «Імпорт прайсу».',
    );
  const res = importPriceTable_(table);
  alert_(
    'Імпорт (' +
      source +
      '): додано ' +
      res.added +
      ', пропущено ' +
      res.skipped +
      (res.note ? '\n' + res.note : ''),
  );
}

function importPriceTable_(table) {
  const ALIAS = {
    група: 'group',
    назва_uk: 'name_uk',
    назва_ru: 'name_ru',
    ціна: 'price',
    ціна_від: 'price_from',
    ціна_до: 'price_to',
    примітка_uk: 'note_uk',
    примітка_ru: 'note_ru',
    порядок: 'sort',
    показувати: 'show',
    на_головну: 'home',
    на_картці: 'card',
  };
  const head = table[0].map(function (h) {
    const k = String(h)
      .replace(/^\uFEFF/, '')
      .trim()
      .toLowerCase();
    return ALIAS[k] || k;
  });
  const idx = function (k) {
    return head.indexOf(k);
  };
  ['group', 'name_uk'].forEach(function (k) {
    if (idx(k) < 0) throw new Error('У CSV немає колонки ' + k);
  });
  const existing = readPriceRows_();
  if (existing.length)
    return {
      added: 0,
      skipped: table.length - 1,
      note: 'Прайс уже заповнено — імпорт пропущено, щоб не дублювати.',
    };
  const groups = getGroups_();
  const bySlug = {};
  groups.forEach(function (g) {
    bySlug[g.slug] = g.uk;
  });
  const yes = function (v) {
    return /^(1|true|так|yes|y)$/i.test(String(v).trim());
  };
  const get = function (r, k) {
    return idx(k) >= 0 ? String(r[idx(k)] || '').trim() : '';
  };
  const rows = [];
  let skipped = 0;
  table.slice(1).forEach(function (r, i) {
    if (!get(r, 'name_uk')) {
      skipped++;
      return;
    }
    const out = new Array(PRICE_COLS.length).fill('');
    const id = get(r, 'id');
    out[PC.price - 1] = num_(get(r, 'price')) === null ? '' : num_(get(r, 'price'));
    out[PC.from - 1] = num_(get(r, 'price_from')) === null ? '' : num_(get(r, 'price_from'));
    out[PC.to - 1] = num_(get(r, 'price_to')) === null ? '' : num_(get(r, 'price_to'));
    out[PC.nameUk - 1] = get(r, 'name_uk');
    out[PC.group - 1] = bySlug[get(r, 'group')] || get(r, 'group');
    out[PC.show - 1] = idx('show') >= 0 ? yes(get(r, 'show')) : true;
    out[PC.home - 1] = yes(get(r, 'home'));
    out[PC.noteUk - 1] = get(r, 'note_uk');
    out[PC.nameRu - 1] = get(r, 'name_ru');
    out[PC.noteRu - 1] = get(r, 'note_ru');
    out[PC.sort - 1] = num_(get(r, 'sort')) === null ? i + 1 : num_(get(r, 'sort'));
    out[PC.card - 1] = yes(get(r, 'card'));
    out[PC.id - 1] = /^[a-z0-9-]+$/.test(id) ? id : '';
    rows.push(out);
  });
  if (rows.length) {
    const sh = sheet_(SH.PRICES);
    sh.getRange(priceFirstRow_(), 1, rows.length, PRICE_COLS.length).setValues(rows);
  }
  storeDelete_('PRICE_SNAPSHOT'); // початковий імпорт — без записів в «Історію цін»
  setProp_('PRICES_UPDATED_AT', Date.now());
  sheet_(SH.PRICES)
    .getRange('A1')
    .setValue('Ціни оновлено: ' + fmtDate_(new Date(), 'dd.MM.yyyy HH:mm'));
  const sync = priceSync_('імпорт');
  log_('INFO', 'Імпорт прайсу', 'додано ' + rows.length + ', з помилками ' + sync.errors.length);
  return {
    added: rows.length,
    skipped: skipped,
    note: sync.errors.length ? 'Рядків з помилками: ' + sync.errors.length + ' (див. «Журнал»)' : '',
  };
}
