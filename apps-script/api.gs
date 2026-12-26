/**
 * api.gs — web app (Розгортання: «Виконувати від: мене», «Доступ: усі»).
 *
 * GET  ?action=prices  → прайс (кеш 5 хв)
 * GET  ?action=status  → { ok, open, nextOpen, tz }
 * GET  ?action=status&id=RK-2026-0042&key=FORM_KEY → стан SMOKE-заявки у «Вхідних» і «Заявках» (npm run smoke:concurrency)
 * GET  ?action=open&id=RK-2026-0042 → перехід до рядка заявки (для кнопки в Telegram)
 * POST (text/plain, тіло JSON) action=lead → { ok, id } | { ok:false, error }
 * POST (звичайна HTML-форма без JavaScript, application/x-www-form-urlencoded) → HTML-сторінка «Дякуємо»
 */

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** Запам'ятовує адресу /exec (у тригерах і редакторі ScriptApp.getService().getUrl() дає /dev). */
function rememberWebAppUrl_() {
  try {
    const url = ScriptApp.getService().getUrl() || '';
    if (/\/exec$/.test(url) && prop_('WEB_APP_URL') !== url) setProp_('WEB_APP_URL', url);
  } catch (e) {
    /* не критично */
  }
}

function doGet(e) {
  rememberWebAppUrl_();
  const action = (e && e.parameter && e.parameter.action) || '';
  try {
    if (action === 'prices') return json_(getPrices_().payload);
    if (action === 'status' && e.parameter.id !== undefined) return json_(smokeLeadStatus_(e.parameter));
    if (action === 'status') return json_(statusPayload_(new Date()));
    if (action === 'open') return openLeadPage_(e.parameter.id);
    return json_({ ok: false, error: 'action' });
  } catch (err) {
    log_('ERROR', 'GET ' + action, String((err && err.stack) || err));
    return json_({ ok: false, error: 'server' });
  }
}

function doPost(e) {
  rememberWebAppUrl_();
  const raw = (e && e.postData && e.postData.contents) || '';
  const isJson = /^\s*\{/.test(raw);
  let body;
  try {
    body = isJson ? JSON.parse(raw) : formToLead_(e || {});
  } catch (err) {
    return isJson ? json_({ ok: false, error: 'server' }) : leadHtml_({ ok: false, error: 'server' }, 'uk');
  }
  let res;
  try {
    res = body.action === 'lead' ? handleLead_(body) : { ok: false, error: 'server' };
  } catch (err) {
    log_('ERROR', 'POST ' + body.action, String((err && err.stack) || err));
    res = { ok: false, error: 'server' };
  }
  return isJson ? json_(res) : leadHtml_(res, body.lang);
}

/**
 * Форма без JavaScript надсилає плоскі поля (як у LeadForm.astro) — перекладаємо їх у тіло контракту.
 * Фото так не передаються (Apps Script не приймає multipart), тож photos порожній.
 */
function formToLead_(e) {
  const many = e.parameters || {};
  const one = e.parameter || {};
  const get = function (k) {
    const list = many[k] || (one[k] !== undefined ? [one[k]] : []);
    for (let i = 0; i < list.length; i++) if (String(list[i]).trim()) return String(list[i]).trim();
    return '';
  };
  return {
    action: 'lead',
    key: get('key'),
    hp: get('website') || get('hp'),
    lang: get('lang'),
    page: get('page'),
    referrer: get('referrer'),
    utm: {
      source: get('utm_source'),
      medium: get('utm_medium'),
      campaign: get('utm_campaign'),
      term: get('utm_term'),
      content: get('utm_content'),
    },
    type: get('clientType') === 'company' || get('type') === 'company' ? 'company' : 'person',
    name: get('name'),
    phone: get('phone'),
    company: get('company'),
    city: get('city'),
    group: get('group'),
    weight: get('weight'),
    pickup: get('pickup') === 'yes' || get('pickup') === 'true',
    product: get('product'),
    comment: get('comment'),
    photos: [],
    turnstile: get('cf-turnstile-response'),
  };
}

/** Відповідь для форми без JS: проста сторінка з посиланням назад. */
function leadHtml_(res, lang) {
  const ru = lang === 'ru';
  const site = prop_('SITE_URL', 'https://resurskabel.com.ua');
  const title = res.ok
    ? ru
      ? 'Заявка отправлена'
      : 'Заявку надіслано'
    : ru
      ? 'Не удалось отправить заявку'
      : 'Не вдалося надіслати заявку';
  const text = res.ok
    ? ru
      ? 'Спасибо! Мы свяжемся с вами в ближайшее время.'
      : "Дякуємо! Ми зв'яжемося з вами найближчим часом."
    : res.error === 'phone'
      ? ru
        ? 'Проверьте номер телефона: +38 (0XX) XXX XX XX.'
        : 'Перевірте номер телефону: +38 (0XX) XXX XX XX.'
      : res.error === 'rate'
        ? ru
          ? 'Вы уже отправили несколько заявок — мы перезвоним.'
          : 'Ви вже надіслали кілька заявок — ми зателефонуємо.'
        : ru
          ? 'Попробуйте ещё раз или позвоните нам.'
          : 'Спробуйте ще раз або зателефонуйте нам.';
  const back = ru ? 'Вернуться на сайт' : 'Повернутися на сайт';
  return HtmlService.createHtmlOutput(
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<div style="font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:1rem;text-align:center">' +
      '<h1 style="font-size:1.5rem">' +
      escHtml_(title) +
      '</h1><p>' +
      escHtml_(text) +
      '</p>' +
      (res.ok && res.id ? '<p>№ ' + escHtml_(res.id) + '</p>' : '') +
      '<p><a href="' +
      escHtml_(site + (ru ? '/ru/' : '/')) +
      '" target="_top">' +
      escHtml_(back) +
      '</a></p></div>',
  ).setTitle(title);
}

function statusPayload_(now) {
  const sched = getSchedule_();
  return {
    ok: true,
    open: isOpenAt_(now, sched),
    nextOpen: nextOpen_(now, sched),
    tz: TZ,
    // Пн…Нд: години або null (вихідний). Звідси сайт бере графік під час збірки (scripts/sync-schedule.ts)
    schedule: sched.slice(1).map(function (d) {
      return d ? { from: minToHhmm_(d.start), to: minToHhmm_(d.end) } : null;
    }),
  };
}

/**
 * Перевірка після живого тесту (npm run smoke:concurrency): де SMOKE-заявка — у «Вхідних» (стан) і в «Заявках» (рядки),
 * плюс порожні рядки в «Заявках». Ключ форми публічний (він є в HTML сайту), тому відповідаємо лише про заявки
 * [SMOKE]: про справжній номер відповідь така сама, як про неіснуючий.
 */
function smokeLeadStatus_(p) {
  const key = prop_('FORM_KEY');
  if (!key || String(p.key || '') !== key) return { ok: false, error: 'key' };
  const id = String(p.id);
  const valid = /^RK-\d{4}-\d{4,}$/.test(id);
  const sh = sheet_(SH.LEADS);
  const rows = (valid ? findRowsById_(sh, id) : []).filter(function (r) {
    return /^\[SMOKE\]/.test(String(sh.getRange(r, LC.comment).getValue()));
  });
  const inbox = (valid ? inboxRowsById_(id) : []).filter(function (x) {
    try {
      return leadFromInbox_(x.data).smoke === true;
    } catch (e) {
      return false;
    }
  });
  // Ще в черзі (Script Properties), до «Вхідних»
  const queued = valid ? prop_(STASH_PREFIX + id) : null;
  if (queued)
    try {
      if (JSON.parse(queued).smoke === true) inbox.push({ state: 'у черзі' });
    } catch (e) {
      /* не SMOKE або зіпсований — як неіснуючий */
    }
  const blank = blankRows_(sh, LEAD_COLS);
  return {
    ok: true,
    id: id,
    found: rows.length > 0,
    rows: rows,
    inbox: inbox.map(function (x) {
      return x.state;
    }),
    blankTotal: blank.length,
    blankTop: blank.filter(function (r) {
      return r <= 21; // перші 20 рядків даних
    }),
  };
}

/**
 * Сторінка-перехід до рядка заявки (кнопка «Відкрити в таблиці»). Таблиця відкриється лише тим, хто має доступ.
 * Рядка ще немає (заявка у «Вхідних») — спершу переносимо «Вхідні», потім шукаємо знову.
 * Не знайдено — відкриваємо аркуш «Заявки» без рядка. Хто знає номер, дізнається з посилання номер рядка
 * (дані таблиці — ні: вона приватна).
 */
function openLeadPage_(id) {
  id = String(id || '');
  let sh = sheet_(String(id).indexOf('EQ-') === 0 ? SH.EQUIP : SH.LEADS);
  let row = 0;
  if (/^(RK|EQ)-\d{4}-\d{4,}$/.test(id)) {
    const find = function () {
      const rows = findRowsById_(sh, id);
      return rows.length === 1 ? rows[0] : 0;
    };
    row = find();
    if (!row) {
      syncInbox_({ force: true });
      row = find();
    }
  }
  const target = ss_().getUrl() + '#gid=' + sh.getSheetId() + (row ? '&range=A' + row : '');
  const safe = escHtml_(target);
  return HtmlService.createHtmlOutput(
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<p style="font:18px sans-serif;margin:24px"><a href="' +
      safe +
      '" target="_top">📋 Відкрити «Заявки»</a></p>' +
      '<script>try{window.top.location.href=' +
      JSON.stringify(target) +
      '}catch(e){}</script>',
  ).setTitle('Ресурс Кабель — заявки');
}
