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

// ---------- Приймання заявки ----------

/** Обробка POST action=lead. Повертає об'єкт відповіді за контрактом. */
function handleLead_(b) {
  const key = prop_('FORM_KEY');
  if (!key || String(b.key || '') !== key) return { ok: false, error: 'key' };
  if (str_(b.hp)) {
    log_('INFO', 'Honeypot', 'Заявку від бота відкинуто (сторінка ' + str_(b.page, 100) + ')');
    return { ok: true, id: 'RK-' + fmtDate_(new Date(), YEAR_FMT) + '-0000' };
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
  // Час кроків — у «Журнал», щоб було видно, що гальмує (сайт чекає на відповідь).
  const t0 = Date.now(),
    ms = {};
  const lap = function (k, since) {
    ms[k] = ((Date.now() - since) / 1000).toFixed(1);
  };

  // 1) запис рядка
  let t = Date.now();
  writeLead_(lead);
  lap('запис', t);
  t = Date.now();
  // 2) фото → Drive, 3) посилання в рядок
  if (photos.length) {
    try {
      savePhotos_(lead, photos);
    } catch (e) {
      log_('ERROR', 'Фото', lead.id + ': ' + e);
    }
  }
  if (photos.length) lap('фото', t);
  // 4) Telegram (помилка не ламає заявку — повтор тригером)
  t = Date.now();
  try {
    sendLeadToTelegram_(lead, photos);
  } catch (e) {
    log_('ERROR', 'Telegram', lead.id + ': ' + e.message + ' — повтор через 5 хв');
    queueTelegram_(lead.id);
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
  return { ok: true, id: lead.id };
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
    const ext = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'image/heic': 'heic',
      'image/heif': 'heif',
    }[mime];
    const safe =
      str_(p.name, 60)
        .replace(/[^\wА-Яа-яІіЇїЄєҐґ.\-]+/g, '_')
        .replace(/\.[^.]*$/, '') || 'photo';
    out.push({ name: i + 1 + '-' + safe + '.' + ext, mime: mime, bytes: bytes });
  }
  return out;
}

/** Не більше 3 заявок з одного телефону за 10 хв. */
function rateCheck_(phone) {
  return withLock_(function () {
    const cache = CacheService.getScriptCache();
    const k = 'rate_' + phone.replace(/\D/g, '');
    const now = Date.now();
    const list = JSON.parse(cache.get(k) || '[]').filter(function (t) {
      return now - t < RATE_WINDOW_S * 1000;
    });
    if (list.length >= RATE_MAX) return false;
    list.push(now);
    cache.put(k, JSON.stringify(list), RATE_WINDOW_S);
    return true;
  });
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

/** Наступний номер RK-2026-0001 / EQ-2026-0001 (лічильник у Script Properties, під блокуванням). */
function nextLeadId_(kind) {
  const year = fmtDate_(new Date(), YEAR_FMT);
  const k = 'SEQ_' + kind + '_' + year;
  const n = Number(prop_(k, '0')) + 1;
  setProp_(k, n);
  return kind + '-' + year + '-' + ('000' + n).slice(-4);
}

/** Пише заявку рядком 2 (нові — зверху). */
function writeLead_(lead) {
  withLock_(function () {
    const isEq = lead.kind === 'EQ';
    const sh = sheet_(isEq ? SH.EQUIP : SH.LEADS);
    const cols = isEq ? EQ_COLS : LEAD_COLS;
    lead.id = nextLeadId_(lead.kind);
    const v = {
      id: lead.id,
      created: lead.created,
      source: lead.source,
      utm: lead.utm,
      type: lead.typeLabel,
      name: lead.name,
      phone: lead.phone,
      company: lead.company,
      city: lead.city,
      group: lead.groupName,
      weight: lead.weight,
      pickup: lead.pickup,
      photos: '',
      status: 'Нова',
      comment: lead.comment,
      page: lead.page,
      modified: lead.created,
      model: lead.model,
    };
    const row = cols.map(function (c) {
      return v[c.k] === undefined ? '' : v[c.k];
    });
    sh.insertRowBefore(2);
    fixInsertedTopRow_(sh, cols.length);
    sh.getRange(2, 1, 1, cols.length).setValues([row]);
    if (!isEq)
      sh.getRange(2, LC.respMin).setFormulaR1C1(
        lf_(
          '=IF(AND(ISNUMBER(RC' +
            LC.taken +
            '),ISNUMBER(RC' +
            LC.created +
            ')),ROUND((RC' +
            LC.taken +
            '-RC' +
            LC.created +
            ')*1440),"")',
        ),
      );
    SpreadsheetApp.flush();
  });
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
function savePhotos_(lead, photos) {
  const month = getOrCreateFolder_(photoRoot_(), fmtDate_(lead.created, 'yyyy-MM'));
  const folder = month.createFolder(lead.id); // приватна: успадковує доступ батьківської папки
  photos.forEach(function (p) {
    folder.createFile(Utilities.newBlob(p.bytes, p.mime, p.name));
  });
  lead.photoCount = photos.length;
  lead.folderUrl = folder.getUrl();
  withLock_(function () {
    const isEq = lead.kind === 'EQ';
    const sh = sheet_(isEq ? SH.EQUIP : SH.LEADS);
    const row = findRowById_(sh, lead.id);
    if (row)
      sh.getRange(row, isEq ? EC.photos : LC.photos).setFormula(
        lf_('=HYPERLINK("' + lead.folderUrl + '","📁 ' + photos.length + ' фото")'),
      );
  });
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
function locateLead_(id) {
  const name = String(id).indexOf('EQ-') === 0 ? SH.EQUIP : SH.LEADS;
  const sh = sheet_(name);
  const row = findRowById_(sh, id);
  return row ? { sh: sh, row: row } : null;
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
