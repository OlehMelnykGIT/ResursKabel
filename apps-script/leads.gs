/**
 * leads.gs — приймання заявок із сайту, запис у «Заявки»/«Обладнання», фото на Drive,
 * onEdit-правила, знеособлення, резервні копії.
 */

const LIMITS = {
  name: 100,
  company: 150,
  city: 150,
  comment: 2000,
  page: 300,
  referrer: 300,
  utm: 100,
  product: 200,
  weight: 30,
};
const PHOTO_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
const PHOTO_MAX = 5;
const PHOTO_MAX_B64 = 8 * 1024 * 1024;
const RATE_MAX = 3,
  RATE_WINDOW_S = 600;
// Загальний ліміт на всі телефони разом: захист від бота, що міняє номери (ключ форми публічний).
const RATE_ALL_MAX = 15;

// ---------- Приймання заявки ----------

/** Обробка POST action=lead. Повертає об'єкт відповіді за контрактом. */
function handleLead_(b) {
  const key = prop_('FORM_KEY');
  if (!key || String(b.key || '') !== key) return { ok: false, error: 'key' };
  if (str_(b.hp)) {
    log_('INFO', 'Honeypot', 'Заявку від бота відкинуто (сторінка ' + str_(b.page, 100) + ')');
    return { ok: true, id: 'RK-' + fmtDate_(new Date(), YEAR_FMT) + '-0000' };
  }
  // Повторне надсилання тієї самої форми (обрив мережі після запису) → та сама відповідь, без дубля.
  const sub = /^[\w-]{8,64}$/.test(String(b.submissionId || '')) ? 'sub_' + b.submissionId : '';
  const cache = CacheService.getScriptCache();
  if (sub) {
    const prev = cache.get(sub);
    if (prev) return JSON.parse(prev);
  }
  if (prop_('TURNSTILE_SECRET') && !verifyTurnstile_(b.turnstile)) return { ok: false, error: 'key' };

  const phone = normalizePhone_(b.phone);
  if (!phone) return { ok: false, error: 'phone' };

  const photos = validatePhotos_(b.photos);
  if (!photos) return { ok: false, error: 'files' };

  if (!rateCheck_(phone)) {
    log_('WARN', 'Rate limit', 'Забагато заявок з ' + maskPhone_(phone));
    return { ok: false, error: 'rate' };
  }

  const isEq = !!str_(b.product) || b.group === EQUIP_GROUP_SLUG;
  const lead = buildLead_(b, phone, isEq);
  // Перевірка на бойовому (npm run smoke:lead): рядок одразу «Спам» з «[SMOKE]», у Telegram — «🧪 SMOKE» без кнопок.
  // Приймається лише з правильним ключем (перевірено вище) і проходить ті самі ліміти, що й звичайна заявка.
  if (b.smoke === true) {
    lead.smoke = true;
    lead.comment = ('[SMOKE] ' + lead.comment).trim();
  }
  // Час кроків — у «Журнал», щоб було видно, що гальмує (сайт чекає на відповідь).
  const t0 = Date.now(),
    ms = {};
  const lap = function (k, since) {
    ms[k] = ((Date.now() - since) / 1000).toFixed(1);
  };

  // 1) номер (коротке блокування) → 2) папка для фото → 3) рядок разом із посиланням (одне блокування)
  //    → 4) файли в папку (без блокування) → 5) Telegram
  let t = Date.now();
  lead.id = withLock_(function () {
    return nextLeadId_(lead.kind);
  });
  let folder = null;
  if (photos.length) {
    try {
      folder = monthFolder_(lead.created).createFolder(lead.id); // приватна: успадковує доступ батьківської
      lead.folderUrl = folder.getUrl();
      lead.photoCount = photos.length;
    } catch (e) {
      log_('ERROR', 'Фото', lead.id + ': папку не створено: ' + e);
    }
  }
  // Рядок не записався (наприклад, таблиця зайнята довше за хвилину) — заявку не губимо:
  // повні дані йдуть у Telegram з позначкою «не записано», клієнт отримує номер.
  let saved = true;
  try {
    writeLead_(lead, ms);
  } catch (e) {
    saved = false;
    lead.notSaved = true;
    log_(
      'ERROR',
      'Запис заявки',
      lead.id + ': ⚠️ немає в таблиці: ' + e + ' — надсилаю в Telegram з позначкою «не записано»',
    );
  }
  lap('запис', t);
  if (folder) {
    t = Date.now();
    photos.forEach(function (p) {
      try {
        folder.createFile(Utilities.newBlob(p.bytes, p.mime, p.name));
      } catch (e) {
        log_('ERROR', 'Фото', lead.id + ': ' + p.name + ': ' + e);
      }
    });
    lap('фото', t);
  }
  t = Date.now();
  try {
    sendLeadToTelegram_(lead, photos);
  } catch (e) {
    if (!saved) {
      // Ні таблиці, ні Telegram: сказати клієнтові правду, щоб він подзвонив.
      log_('ERROR', 'Заявку втрачено', lead.id + ': ' + maskPhone_(phone) + ' · Telegram: ' + e.message);
      return { ok: false, error: 'server' };
    }
    log_('ERROR', 'Telegram', lead.id + ': ' + e.message + ' — повтор через 5 хв');
    queueTelegram_(lead.id, { need: 'all' });
  }
  lap('Telegram', t);
  lap('разом', t0);

  log_(
    'INFO',
    'Нова заявка',
    lead.id +
      ' · ' +
      lead.groupName +
      ' · ' +
      maskPhone_(phone) +
      ' · фото ' +
      photos.length +
      ' · с: ' +
      Object.keys(ms)
        .map(function (k) {
          return k + ' ' + ms[k];
        })
        .join(', '),
  );
  const res = { ok: true, id: lead.id };
  if (sub) cache.put(sub, JSON.stringify(res), 1800);
  return res;
}

function verifyTurnstile_(token) {
  if (!token) return false;
  try {
    const res = UrlFetchApp.fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'post',
      muteHttpExceptions: true,
      payload: { secret: prop_('TURNSTILE_SECRET'), response: String(token) },
    });
    return JSON.parse(res.getContentText()).success === true;
  } catch (e) {
    log_('WARN', 'Turnstile', String(e));
    return true;
  } // збій Cloudflare не блокує клієнтів
}

/** null — якщо фото невалідні; інакше масив {name, mime, bytes, b64len}. */
function validatePhotos_(list) {
  if (list === undefined || list === null || list === '') return [];
  if (!Array.isArray(list) || list.length > PHOTO_MAX) return null;
  let total = 0;
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const p = list[i] || {};
    const mime = String(p.mime || '').toLowerCase();
    if (PHOTO_MIMES.indexOf(mime) < 0) return null;
    const data = String(p.data || '')
      .replace(/^data:[^;]+;base64,/, '')
      .replace(/\s/g, '');
    if (!data || !/^[A-Za-z0-9+/]+=*$/.test(data)) return null;
    total += data.length;
    if (total > PHOTO_MAX_B64) return null;
    let bytes;
    try {
      bytes = Utilities.base64Decode(data);
    } catch (e) {
      return null;
    }
    // Тип визначаємо за вмістом, а не за словами клієнта: довільні байти з mime «image/heic» не приймаємо.
    const real = sniffImage_(bytes);
    if (!real) return null;
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic' }[real];
    const safe =
      str_(p.name, 60)
        .replace(/[^\wА-Яа-яІіЇїЄєҐґ.\-]+/g, '_')
        .replace(/\.[^.]*$/, '') || 'photo';
    out.push({ name: i + 1 + '-' + safe + '.' + ext, mime: real, bytes: bytes });
  }
  return out;
}

/** Тип зображення за першими байтами: jpeg / png / webp / heic (HEIF) або '' . */
function sniffImage_(bytes) {
  const b = function (i) {
    return bytes[i] === undefined ? -1 : bytes[i] & 0xff;
  };
  const ascii = function (from, len) {
    let s = '';
    for (let i = from; i < from + len; i++) s += String.fromCharCode(b(i));
    return s;
  };
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return 'image/jpeg';
  if (b(0) === 0x89 && ascii(1, 3) === 'PNG') return 'image/png';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp';
  if (ascii(4, 4) === 'ftyp' && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1|avif)$/.test(ascii(8, 4)))
    return 'image/heic';
  return '';
}

/** Не більше 3 заявок з одного телефону і 15 усього за 10 хв. */
function rateCheck_(phone) {
  // Читання й запис обох лімітів — атомарно під блокуванням: без нього одночасні запити читають
  // той самий порожній кеш і проходять усі. Усередині лише CacheService, тож блокування — мілісекунди.
  let flood = false;
  const ok = withLock_(function () {
    return rateCheckLocked_(phone, function () {
      flood = true;
    });
  }, 10000);
  if (flood) floodAlert_();
  return ok;
}

/** Попередження в групу — поза блокуванням (мережа). */
function floodAlert_() {
  log_('WARN', 'Підозра на спам', 'Понад ' + RATE_ALL_MAX + ' заявок за 10 хв — форму пригальмовано');
  try {
    tgApi_('sendMessage', {
      chat_id: prop_('TG_CHAT_ID'),
      text:
        '⚠️ Підозра на спам: понад ' +
        RATE_ALL_MAX +
        ' заявок за 10 хв. Нові заявки з сайту тимчасово відхиляються (до 10 хв). Перевірте «Заявки».',
    });
  } catch (e) {
    /* не критично */
  }
}

function rateCheckLocked_(phone, onFlood) {
  const cache = CacheService.getScriptCache();
  const now = Date.now();
  const fresh = function (k) {
    return JSON.parse(cache.get(k) || '[]').filter(function (t) {
      return now - t < RATE_WINDOW_S * 1000;
    });
  };
  const k = 'rate_' + phone.replace(/\D/g, '');
  const mine = fresh(k);
  if (mine.length >= RATE_MAX) return false;
  const all = fresh('rate_all');
  if (all.length >= RATE_ALL_MAX) {
    if (!cache.get('flood_alert')) {
      cache.put('flood_alert', '1', 1800);
      onFlood();
    }
    return false;
  }
  mine.push(now);
  all.push(now);
  cache.put(k, JSON.stringify(mine), RATE_WINDOW_S);
  cache.put('rate_all', JSON.stringify(all), RATE_WINDOW_S);
  return true;
}

function buildLead_(b, phone, isEq) {
  const utm = b.utm && typeof b.utm === 'object' ? b.utm : {};
  const u = ['source', 'medium', 'campaign'].map(function (k) {
    return str_(utm[k], LIMITS.utm);
  });
  const group = groupBySlug_(isEq ? EQUIP_GROUP_SLUG : str_(b.group, 80));
  const weightRaw = str_(b.weight, LIMITS.weight);
  const weight = num_(weightRaw);
  let comment = str_(b.comment, LIMITS.comment);
  if (weightRaw && weight === null)
    comment = ('Вага (як вказав клієнт): ' + weightRaw + '\n' + comment).trim();
  let refHost = '';
  const ref = str_(b.referrer, LIMITS.referrer);
  const m = ref.match(/^https?:\/\/([^/?#]+)/i);
  if (m) refHost = m[1].replace(/^www\./, '');
  const lang = /^(uk|ru)$/.test(String(b.lang)) ? String(b.lang) : 'uk';
  return {
    kind: isEq ? 'EQ' : 'RK',
    created: new Date(),
    source: 'Форма сайту',
    utm: u.some(String) ? u.join(' / ') : '',
    utmSource: u[0],
    utmMedium: u[1],
    typeLabel: b.type === 'company' ? 'Компанія' : 'Фізособа',
    name: str_(b.name, LIMITS.name),
    phone: phone,
    company: str_(b.company, LIMITS.company),
    city: str_(b.city, LIMITS.city),
    groupSlug: group.slug,
    groupName: group.uk,
    weight: weight !== null && weight >= 0 ? weight : '',
    pickup: b.pickup === true || b.pickup === 'true' || b.pickup === 'on',
    model: str_(b.product, LIMITS.product),
    comment: comment,
    pagePath: str_(b.page, LIMITS.page),
    page: [str_(b.page, LIMITS.page), lang, refHost ? 'ref: ' + refHost : ''].filter(String).join(' · '),
    photoCount: 0,
    folderUrl: '',
  };
}

/**
 * Наступний номер RK-2026-0001 / EQ-2026-0001. Викликати під блокуванням.
 * max(лічильник у Script Properties, найбільший номер цього року в аркуші) + 1: якщо лічильник зник
 * (властивості перезаписали в редакторі «Властивостей скрипту»), номери не підуть по колу.
 */
function nextLeadId_(kind) {
  const year = fmtDate_(new Date(), YEAR_FMT);
  const k = 'SEQ_' + kind + '_' + year;
  const counter = Number(prop_(k, '0')) || 0;
  const inSheet = maxIdInSheet_(kind, year);
  if (inSheet > counter)
    log_(
      'WARN',
      'Лічильник номерів',
      k + '=' + counter + ', а в аркуші вже є ' + kind + '-' + year + '-' + inSheet + ' — продовжую з нього',
    );
  const n = Math.max(counter, inSheet) + 1;
  setProp_(k, n);
  return kind + '-' + year + '-' + ('000' + n).slice(-4);
}

/** Найбільший номер виду KIND-YEAR-NNNN у колонці A відповідного аркуша (0, якщо немає). */
function maxIdInSheet_(kind, year) {
  const sh = sheet_(kind === 'EQ' ? SH.EQUIP : SH.LEADS);
  const last = sh.getLastRow();
  if (last < 2) return 0;
  const re = new RegExp('^' + kind + '-' + year + '-(\\d+)$');
  let max = 0;
  sh.getRange(2, 1, last - 1, 1)
    .getValues()
    .forEach(function (r) {
      const m = String(r[0]).match(re);
      if (m && Number(m[1]) > max) max = Number(m[1]);
    });
  return max;
}

/**
 * Разово, вручну з редактора: дублі номерів у «Заявках» і «Обладнанні».
 * У кожній групі дублів найновіший рядок (за «Створено») лишає номер, старші отримують нові
 * вільні номери, а в «Коментар» дописується «(був RK-…)».
 *   fixDuplicateIds()                 — лише план (у «Журнал» і в лог виконання), нічого не змінює
 *   fixDuplicateIds({ apply: true })  — застосувати
 * Старі повідомлення Telegram зі старими номерами після цього ведуть на рядок, що номер зберіг.
 */
/** Для кнопки «Виконати» в редакторі (вона не передає параметри): застосувати план fixDuplicateIds(). */
function fixDuplicateIdsApply() {
  return fixDuplicateIds({ apply: true });
}

function fixDuplicateIds(opts) {
  const apply = !!(opts && opts.apply === true);
  const plan = [];
  [
    [SH.LEADS, LC],
    [SH.EQUIP, EC],
  ].forEach(function (t) {
    const sh = sheet_(t[0]),
      C = t[1],
      last = sh.getLastRow();
    if (last < 2) return;
    const vals = sh.getRange(2, 1, last - 1, Math.max(C.created, C.comment)).getValues();
    const groups = {};
    vals.forEach(function (r, i) {
      const id = String(r[0] || '');
      if (!/^(RK|EQ)-\d{4}-\d+$/.test(id)) return;
      (groups[id] = groups[id] || []).push({
        row: i + 2,
        created: r[C.created - 1],
        comment: r[C.comment - 1],
      });
    });
    Object.keys(groups).forEach(function (id) {
      const g = groups[id];
      if (g.length < 2) return;
      const time = function (x) {
        return x.created instanceof Date ? x.created.getTime() : 0;
      };
      g.sort(function (a, b) {
        return time(a) - time(b);
      });
      g.slice(0, -1).forEach(function (x) {
        plan.push({
          sheet: t[0],
          row: x.row,
          id: id,
          created: x.created,
          comment: x.comment,
          col: C.comment,
        });
      });
    });
  });

  const fmt = function (p) {
    return (
      '«' +
      p.sheet +
      '», рядок ' +
      p.row +
      ': ' +
      p.id +
      ' (створено ' +
      (p.created instanceof Date ? fmtDate_(p.created, 'dd.MM.yyyy HH:mm') : '?') +
      ')' +
      (p.newId ? ' → ' + p.newId : ' → новий номер')
    );
  };
  if (!plan.length) {
    log_('INFO', 'fixDuplicateIds', 'Дублів номерів немає');
    return { apply: apply, changes: [] };
  }
  if (apply) {
    withLock_(function () {
      plan.forEach(function (p) {
        const sh = sheet_(p.sheet);
        // Рядки могли зсунутися (нові заявки зверху) — перевіряємо, що на місці той самий номер
        if (String(sh.getRange(p.row, 1).getValue()) !== p.id) {
          p.skipped = 'рядок зсунувся — запустіть ще раз';
          return;
        }
        p.newId = nextLeadId_(p.id.slice(0, 2));
        sh.getRange(p.row, 1).setValue(p.newId);
        const note = ('(був ' + p.id + ')' + (p.comment ? '\n' + p.comment : '')).trim();
        sh.getRange(p.row, p.col).setValue(cellText_(note));
      });
    }, 60000);
  }
  const lines = plan.map(function (p) {
    return fmt(p) + (p.skipped ? ' — пропущено: ' + p.skipped : '');
  });
  log_(
    'INFO',
    'fixDuplicateIds' + (apply ? ' (застосовано)' : ' (план, нічого не змінено)'),
    lines.join('\n'),
  );
  console.log(lines.join('\n'));
  return {
    apply: apply,
    changes: plan.map(function (p) {
      return { sheet: p.sheet, row: p.row, from: p.id, to: p.newId || '', skipped: p.skipped || '' };
    }),
  };
}

/** Для кнопки «Виконати» в редакторі: застосувати план removeBlankLeadRows(). */
function removeBlankLeadRowsApply() {
  return removeBlankLeadRows({ apply: true });
}

/**
 * Разово, вручну з редактора: порожні рядки серед даних у «Заявках» і «Обладнанні».
 *   removeBlankLeadRows()                 — лише план (у «Журнал»), нічого не змінює
 *   removeBlankLeadRows({ apply: true })  — видалити
 * Рядок з будь-якими даними (навіть без номера) і вільні рядки під останнім записом не чіпаємо.
 */
function removeBlankLeadRows(opts) {
  const apply = !!(opts && opts.apply === true);
  const scan = function () {
    return [
      [SH.LEADS, LEAD_COLS],
      [SH.EQUIP, EQ_COLS],
    ].map(function (t) {
      return { sheet: t[0], rows: blankRows_(sheet_(t[0]), t[1]) };
    });
  };
  // З apply шукаємо вже під блокуванням: за старим планом рядки могли зсунутися.
  const plan = apply
    ? withLock_(function () {
        const found = scan();
        found.forEach(function (p) {
          const sh = sheet_(p.sheet);
          // Знизу вгору, сусідні рядки — одним викликом
          for (let i = p.rows.length - 1; i >= 0; i--) {
            const end = p.rows[i];
            while (i > 0 && p.rows[i - 1] === p.rows[i] - 1) i--;
            sh.deleteRows(p.rows[i], end - p.rows[i] + 1);
          }
        });
        return found;
      }, 60000)
    : scan();
  const text = plan
    .map(function (p) {
      return (
        '«' +
        p.sheet +
        '»: порожніх рядків ' +
        p.rows.length +
        (p.rows.length ? ' (' + p.rows.join(', ') + ')' : '')
      );
    })
    .join('\n');
  log_('INFO', 'removeBlankLeadRows' + (apply ? ' (видалено)' : ' (план, нічого не змінено)'), text);
  return { apply: apply, changes: plan };
}

/**
 * Пише заявку в рядок 2 (нові — зверху) або, якщо в «Налаштуваннях» вимкнено «Нові заявки зверху»,
 * у перший вільний рядок знизу (швидше). Значення від клієнта екрануються (cellText_), щоб «=…» не стало формулою.
 */
function writeLead_(lead, ms) {
  const isEq = lead.kind === 'EQ';
  const cols = isEq ? EQ_COLS : LEAD_COLS;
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
    pickup: lead.pickup,
    photos: '',
    status: lead.smoke ? 'Спам' : 'Нова',
    comment: cellText_(lead.comment),
    page: cellText_(lead.page),
    modified: lead.created,
    model: cellText_(lead.model),
  };
  const row = cols.map(function (c) {
    return v[c.k] === undefined ? '' : v[c.k];
  });
  const photoFormula = lead.folderUrl
    ? lf_('=HYPERLINK("' + lead.folderUrl + '","📁 ' + lead.photoCount + ' фото")')
    : '';
  const onTop = getSetting_('Нові заявки зверху', true) === true;
  // «Час відповіді» (Q) — ARRAYFORMULA із заголовка: будь-яке значення в стовпці дає #REF!, тож Q не пишемо.
  const q = isEq ? -1 : LC.respMin - 1;
  const put = function (sh, r) {
    if (q < 0) sh.getRange(r, 1, 1, cols.length).setValues([row]);
    else {
      sh.getRange(r, 1, 1, q).setValues([row.slice(0, q)]);
      sh.getRange(r, q + 2, 1, cols.length - q - 1).setValues([row.slice(q + 1)]);
    }
    if (photoFormula) sh.getRange(r, isEq ? EC.photos : LC.photos).setFormula(photoFormula);
    SpreadsheetApp.flush();
  };
  const isAt = function (sh, r) {
    return String(sh.getRange(r, 1).getValue()) === lead.id || findRowsById_(sh, lead.id).length > 0;
  };
  // Рядок, куди заявку довелося дописати вдруге (0 — записалася з першого разу)
  const again = withLock_(function () {
    const sh = sheet_(isEq ? SH.EQUIP : SH.LEADS);
    let t = Date.now();
    let r = 2;
    if (onTop) {
      sh.insertRowBefore(2);
      if (ms) ms['вставка'] = ((Date.now() - t) / 1000).toFixed(1);
      t = Date.now();
      fixInsertedTopRow_(sh, cols);
      if (ms) ms['формат'] = ((Date.now() - t) / 1000).toFixed(1);
    } else {
      r = firstFreeRow_(sh, cols);
    }
    put(sh, r);
    if (isAt(sh, r)) return 0;
    r = firstFreeRow_(sh, cols);
    put(sh, r);
    if (!isAt(sh, r)) throw new Error('рядок зник двічі');
    return r;
  }, 60000);
  if (again) writtenAgainAlert_(lead, again);
}

/** Заявка зникла після запису, і її дописано знизу: повідомити власника (поза блокуванням — мережа). */
function writtenAgainAlert_(lead, r) {
  const text = 'Заявку записано повторно: ' + lead.id + ', рядок ' + r;
  log_('ERROR', 'Запис заявки', text);
  try {
    tgApi_('sendMessage', {
      chat_id: prop_('TG_CHAT_ID'),
      text: '🛠 ' + text + '. Після першого запису її не було в таблиці.',
    });
  } catch (e) {
    /* саму заявку надсилає sendLeadToTelegram_, а помилка вже в «Журналі» */
  }
}

/** Перший порожній рядок за колонкою «№» (колонки-прапорці мають FALSE у всіх рядках, тож getLastRow не годиться). */
function firstFreeRow_(sh, cols) {
  const ids = sh.getRange(1, 1, sh.getMaxRows(), 1).getValues();
  let last = 1;
  for (let i = ids.length - 1; i >= 1; i--)
    if (ids[i][0] !== '') {
      last = i + 1;
      break;
    }
  // Рядок з даними, але без номера, не затираємо
  do {
    last++;
    if (last >= sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 500);
  } while (rowHasData_(sh.getRange(last, 1, 1, cols.length).getValues()[0], cols));
  return last;
}

// ---------- Фото ----------

function getOrCreateFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function photoRoot_() {
  const id = getSetting_('ID папки фото', '');
  if (!id) throw new Error('Немає «ID папки фото» в «Налаштуваннях» — запустіть setup()');
  return DriveApp.getFolderById(id);
}

/** Зберігає фото в Заявки/2026-12/RK-2026-0042 і ставить посилання в колонку «Фото». */
/** Папка місяця (Заявки/2026-12) — ID кешується у властивостях, щоб не шукати щоразу. */
function monthFolder_(date) {
  const ym = fmtDate_(date, 'yyyy-MM');
  const key = 'PHOTO_MONTH_' + ym;
  const id = prop_(key);
  if (id) {
    try {
      return DriveApp.getFolderById(id);
    } catch (e) {
      /* папку видалили — створимо знову */
    }
  }
  const f = getOrCreateFolder_(photoRoot_(), ym);
  setProp_(key, f.getId());
  return f;
}

/** Фото заявки з Drive (для повторного надсилання в Telegram). */
function photosFromFolderUrl_(url) {
  const m = String(url || '').match(/folders\/([\w-]+)/);
  if (!m) return [];
  const out = [];
  const it = DriveApp.getFolderById(m[1]).getFiles();
  while (it.hasNext() && out.length < PHOTO_MAX) {
    const f = it.next();
    out.push({ name: f.getName(), mime: f.getMimeType(), bytes: f.getBlob().getBytes() });
  }
  out.sort(function (a, b) {
    return a.name < b.name ? -1 : 1;
  });
  return out;
}

/** Відновлює об'єкт заявки з рядка (для Telegram: повтор, «Беру», нагадування). */
function leadFromRow_(sh, row) {
  const isEq = sh.getName() === SH.EQUIP;
  const o = rowObj_(sh, row, isEq ? EQ_COLS : LEAD_COLS);
  const photoF = sh.getRange(row, isEq ? EC.photos : LC.photos).getFormula();
  const mUrl = photoF.match(/HYPERLINK\("([^"]+)"/),
    mCnt = photoF.match(/(\d+) фото/);
  const utm = String(o.utm || '').split(' / ');
  const groups = getGroups_().filter(function (g) {
    return g.uk === o.group;
  });
  return {
    kind: isEq ? 'EQ' : 'RK',
    id: String(o.id),
    created: o.created instanceof Date ? o.created : new Date(),
    typeLabel: o.type,
    name: o.name,
    phone: o.phone,
    company: o.company,
    city: o.city,
    groupName: o.group || (isEq ? 'Обладнання' : ''),
    groupSlug: groups.length ? groups[0].slug : '',
    weight: o.weight,
    pickup: o.pickup === true,
    model: o.model || '',
    comment: o.comment,
    smoke: /^\[SMOKE\]/.test(String(o.comment || '')),
    page: o.page,
    pagePath: String(o.page || '').split(' · ')[0],
    utm: o.utm,
    utmSource: utm[0] || '',
    utmMedium: utm[1] || '',
    photoCount: mCnt ? Number(mCnt[1]) : 0,
    folderUrl: mUrl ? mUrl[1] : '',
    status: o.status,
    manager: o.manager,
    taken: isEq ? '' : o.taken,
    _row: row,
    _sheet: sh,
  };
}

/** Знаходить заявку за ID в обох аркушах: {sh, row} або null. */
/**
 * Знаходить заявку за ID: {sh, row}, null — немає, {sh, rows, dup: true} — кілька рядків з цим номером
 * (тоді нічого не змінюємо: можна зачепити чужу заявку; виправлення — fixDuplicateIds()).
 */
function locateLead_(id) {
  const name = String(id).indexOf('EQ-') === 0 ? SH.EQUIP : SH.LEADS;
  const sh = sheet_(name);
  const rows = findRowsById_(sh, id);
  if (!rows.length) return null;
  if (rows.length > 1) {
    log_(
      'WARN',
      'Дубль номера',
      id +
        ': рядки ' +
        rows.join(', ') +
        ' на «' +
        name +
        '» — нічого не змінено, запустіть fixDuplicateIds()',
    );
    return { sh: sh, rows: rows, dup: true };
  }
  return { sh: sh, row: rows[0] };
}

// ---------- onEdit ----------

function onEditInstalled(e) {
  if (!e || !e.range) return;
  const sh = e.range.getSheet();
  const name = sh.getName();
  try {
    if (name === SH.LEADS) onEditLeadRows_(e, sh, LEAD_COLS, LC, false);
    else if (name === SH.EQUIP) onEditLeadRows_(e, sh, EQ_COLS, EC, true);
    else if (name === SH.PRICES) onEditPrices_(e, sh);
  } catch (err) {
    log_('ERROR', 'onEdit', name + '!' + e.range.getA1Notation() + ': ' + err);
  }
}

const NOTE_REASON = 'Вкажіть причину';
const NOTE_WEIGHT = 'Вкажіть фактичну вагу';
const NOTE_AMOUNT = 'Вкажіть суму угоди';

function onEditLeadRows_(e, sh, cols, C, isEq) {
  const r1 = Math.max(2, e.range.getRow()),
    r2 = Math.min(e.range.getLastRow(), r1 + 199);
  if (r2 < r1) return;
  const c1 = e.range.getColumn(),
    c2 = e.range.getLastColumn();
  if (c1 === C.modified && c2 === C.modified) return;
  const now = new Date();
  const statusEdited = C.status >= c1 && C.status <= c2;
  const email = editorEmail_(e).toLowerCase();
  const me = getManagers_().filter(function (m) {
    return m.email && m.email === email;
  })[0];

  for (let r = r1; r <= r2; r++) {
    const o = rowObj_(sh, r, cols);
    if (!o.id && !o.name && !o.phone) continue; // порожній рядок
    sh.getRange(r, C.modified).setValue(now);
    const status = String(o.status || '');

    if (statusEdited && status && status !== 'Нова') {
      if (!isEq && !(o.taken instanceof Date)) sh.getRange(r, C.taken).setValue(now);
      if (!o.manager && me) sh.getRange(r, C.manager).setValue(me.name);
    }
    if (!isEq && status === 'Оплачено' && !(o.paidAt instanceof Date)) sh.getRange(r, C.paidAt).setValue(now);

    // Примітки-підказки.
    setNoteIf_(sh.getRange(r, C.reason), status === 'Відмова' && !o.reason, NOTE_REASON);
    if (!isEq) {
      const paid = status === 'Оплачено';
      setNoteIf_(sh.getRange(r, C.factWeight), paid && o.factWeight === '', NOTE_WEIGHT);
      const offer = num_(o.offer),
        fw = num_(o.factWeight);
      const amountCell = sh.getRange(r, C.amount);
      const parts = [];
      if (paid && o.amount === '') parts.push(NOTE_AMOUNT);
      if (o.amount === '' && offer !== null && fw !== null)
        parts.push('Підказка: ціна × вага = ' + fmtInt_(offer * fw) + ' ₴');
      const cur = amountCell.getNote();
      if (parts.length) {
        if (cur !== parts.join('\n')) amountCell.setNote(parts.join('\n'));
      } else if (cur && (cur.indexOf(NOTE_AMOUNT) === 0 || cur.indexOf('Підказка') === 0))
        amountCell.clearNote();
    }
  }
}

/** Ставить/знімає нашу примітку, не чіпаючи чужих приміток. */
function setNoteIf_(cell, cond, text) {
  const cur = cell.getNote();
  if (cond) {
    if (cur !== text) cell.setNote(text);
  } else if (cur === text) cell.clearNote();
}

// ---------- Персональні дані ----------

/** Запуск вручну: затирає ім'я і телефон у «Відмова»/«Спам», старших за 12 місяців. */
function anonymizeOld() {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - 12);
  let n = 0;
  withLock_(function () {
    [
      [SH.LEADS, LEAD_COLS, LC],
      [SH.EQUIP, EQ_COLS, EC],
    ].forEach(function (t) {
      const sh = sheet_(t[0]),
        C = t[2],
        last = sh.getLastRow();
      if (last < 2) return;
      const vals = sh.getRange(2, 1, last - 1, t[1].length).getValues();
      vals.forEach(function (r, i) {
        const st = r[C.status - 1],
          created = r[C.created - 1];
        if (
          (st === 'Відмова' || st === 'Спам') &&
          created instanceof Date &&
          created < cutoff &&
          (r[C.name - 1] !== '—' || r[C.phone - 1] !== '')
        ) {
          sh.getRange(i + 2, C.name).setValue('—');
          sh.getRange(i + 2, C.phone).setValue('');
          n++;
        }
      });
    });
  });
  log_('INFO', 'anonymizeOld', 'Знеособлено заявок: ' + n);
  toast_('Знеособлено заявок: ' + n);
  return n;
}

// ---------- Резервні копії ----------

/** Щонеділі 03:00: копія таблиці в «Резервні копії», зберігаються 8 останніх. */
function weeklyBackup() {
  if (!featureOn_('Резервні копії')) return;
  const folderId = getSetting_('ID папки резервних копій', '');
  if (!folderId)
    return log_('ERROR', 'Резервна копія', 'Немає «ID папки резервних копій» — запустіть setup()');
  const folder = DriveApp.getFolderById(folderId);
  const ss = ss_();
  const name = ss.getName() + ' — копія ' + fmtDate_(new Date(), 'yyyy-MM-dd HH-mm');
  DriveApp.getFileById(ss.getId()).makeCopy(name, folder);
  const files = [];
  const it = folder.getFiles();
  while (it.hasNext()) files.push(it.next());
  files.sort(function (a, b) {
    return b.getDateCreated() - a.getDateCreated();
  });
  files.slice(8).forEach(function (f) {
    f.setTrashed(true);
  });
  log_('INFO', 'Резервна копія', name + '; видалено старих: ' + Math.max(0, files.length - 8));
}
