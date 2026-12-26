/**
 * telegram.gs — сповіщення в групу менеджерів, кнопки «Беру»/«Спам» (через getUpdates
 * тригером щохвилини, без вебхука), повтор надсилання, нагадування, ранкове зведення.
 */

/** Заглушка для тестів: {calls: [], fail: false}. */
var TG_STUB = null;

function tgApi_(method, payload) {
  payload = payload || {};
  if (TG_STUB) {
    TG_STUB.calls.push({ method: method, payload: payload });
    if (TG_STUB.fail) throw new Error('Telegram недоступний (заглушка)');
    return {
      ok: true,
      result: method === 'sendMessage' ? { message_id: 1000 + TG_STUB.calls.length } : true,
    };
  }
  if (isTestEnv_()) {
    console.log('TG (ENV=test, не надсилаю): ' + method);
    return { ok: true, result: { message_id: 0 } };
  }
  const token = prop_('TG_TOKEN');
  if (!token) throw new Error('TG_TOKEN не заповнено');
  const hasBlob = Object.keys(payload).some(function (k) {
    return payload[k] && typeof payload[k].getBytes === 'function';
  });
  const opts = { method: 'post', muteHttpExceptions: true };
  if (hasBlob) opts.payload = payload;
  else {
    opts.contentType = 'application/json';
    opts.payload = JSON.stringify(payload);
  }
  let res;
  try {
    res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/' + method, opts);
  } catch (e) {
    // Помилка UrlFetchApp містить адресу — разом із токеном. Токен у «Журнал» не пишемо.
    throw new Error(
      'Telegram ' +
        method +
        ': ' +
        String((e && e.message) || e)
          .split(token)
          .join('***'),
    );
  }
  let j;
  try {
    j = JSON.parse(res.getContentText());
  } catch (e) {
    throw new Error('Telegram ' + method + ': HTTP ' + res.getResponseCode());
  }
  if (!j.ok) throw new Error('Telegram ' + method + ': ' + (j.description || res.getResponseCode()));
  return j;
}

function webAppUrl_() {
  try {
    return ScriptApp.getService().getUrl() || '';
  } catch (e) {
    return '';
  }
}

/** Посилання «Відкрити в таблиці»: через web app (рядки зсуваються, тому шукаємо за ID). */
function openLink_(lead) {
  // Пряме посилання на аркуш (без пошуку рядка): нові заявки зверху, а знайти будь-яку — Ctrl+F за номером.
  const sh = sheet_(lead.kind === 'EQ' ? SH.EQUIP : SH.LEADS);
  return ss_().getUrl() + '#gid=' + sh.getSheetId();
}

/** Текст повідомлення про заявку (HTML, усе екрановано). */
function buildLeadMessage_(l) {
  const e = escHtml_;
  const lines = [];
  const head = l.smoke ? '🧪 SMOKE · <b>тестова заявка ' : '🟠 <b>Нова заявка ';
  lines.push(head + e(l.id) + '</b> · ' + e(l.groupName || (l.kind === 'EQ' ? 'Обладнання' : '')));
  if (l.notSaved) lines.push('⚠️ <b>НЕ ЗАПИСАНО В ТАБЛИЦЮ</b> — заявки немає в таблиці, внесіть вручну');
  const who = [e(fmtPhone_(l.phone))];
  if (l.name) who.push(e(l.name) + (l.typeLabel ? ' (' + e(String(l.typeLabel).toLowerCase()) + ')' : ''));
  if (l.company) who.push('🏢 ' + e(l.company));
  lines.push('📞 ' + who.join(' · '));
  const where = [];
  if (l.city) where.push('📍 ' + e(l.city));
  if (l.pickup) where.push('🚚 потрібен вивіз');
  if (where.length) lines.push(where.join(' · '));
  if (l.model) lines.push('🛠 Модель: ' + e(l.model));
  if (l.weight !== '' && l.weight !== null && l.weight !== undefined)
    lines.push('⚖️ ~' + e(fmtInt_(l.weight)) + ' кг');
  if (l.comment) lines.push('💬 ' + e(String(l.comment).slice(0, 700)));
  const src = [];
  if (l.pagePath) src.push('Сторінка: ' + e(l.pagePath));
  if (l.utmSource || l.utmMedium)
    src.push('UTM: ' + e([l.utmSource, l.utmMedium].filter(String).join(' / ')));
  if (src.length) lines.push('🔗 ' + src.join(' · '));
  if (l.photoCount) {
    const inAlbum = l.albumCount === undefined ? l.photoCount : l.albumCount;
    const rest = l.photoCount - inAlbum;
    lines.push(
      '🖼 Фото: ' +
        l.photoCount +
        (inAlbum
          ? ' (нижче' + (rest ? ', ще ' + rest + ' HEIC/WebP — лише в папці' : '') + ')'
          : ' (HEIC/WebP — у папці)') +
        (l.folderUrl ? ' · <a href="' + e(l.folderUrl) + '">Папка</a>' : ''),
    );
  }

  return lines.join('\n');
}

function leadKeyboard_(lead, withActions) {
  const rows = [];
  if (withActions && tgButtonsOn_())
    rows.push([
      { text: '✋ Беру', callback_data: 'take:' + lead.id },
      { text: '🚫 Спам', callback_data: 'spam:' + lead.id },
    ]);
  rows.push([{ text: '📋 Відкрити в таблиці', url: openLink_(lead) }]);
  return { inline_keyboard: rows };
}

/** Повідомлення + фото альбомом (jpeg/png; інші формати — лише в папці). */
function albumPics_(photos) {
  return (photos || [])
    .filter(function (p) {
      return p.mime === 'image/jpeg' || p.mime === 'image/png';
    })
    .slice(0, 10);
}

/** Повідомлення про заявку. Кидає помилку, якщо Telegram не прийняв (тоді — у чергу повтору цілком). */
function sendLeadMessage_(lead) {
  const chat = prop_('TG_CHAT_ID');
  if (!chat && !TG_STUB && !isTestEnv_()) throw new Error('TG_CHAT_ID не заповнено');
  const msg = tgApi_('sendMessage', {
    chat_id: chat,
    text: buildLeadMessage_(lead),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    // SMOKE — без кнопок; «не записано» — лише без «Беру/Спам» (рядка немає)
    reply_markup: lead.smoke ? undefined : leadKeyboard_(lead, !lead.notSaved),
  });
  return msg.result && msg.result.message_id;
}

/** Альбом (jpeg/png) відповіддю на повідомлення. Кидає помилку, якщо Telegram не прийняв. */
function sendLeadAlbum_(pics, msgId) {
  const chat = String(prop_('TG_CHAT_ID'));
  if (pics.length === 1) {
    tgApi_('sendPhoto', {
      chat_id: chat,
      photo: Utilities.newBlob(pics[0].bytes, pics[0].mime, pics[0].name),
      reply_to_message_id: String(msgId || ''),
    });
  } else if (pics.length > 1) {
    const payload = { chat_id: chat, reply_to_message_id: String(msgId || '') };
    payload.media = JSON.stringify(
      pics.map(function (p, i) {
        return { type: 'photo', media: 'attach://p' + i };
      }),
    );
    pics.forEach(function (p, i) {
      payload['p' + i] = Utilities.newBlob(p.bytes, p.mime, p.name);
    });
    tgApi_('sendMediaGroup', payload);
  }
}

/**
 * Повідомлення + фото. Якщо не пройшло саме повідомлення — помилка (заявка йде в чергу цілком).
 * Якщо повідомлення пройшло, а фото ні — у черзі лише фото (група не отримає заявку вдруге).
 */
function sendLeadToTelegram_(lead, photos) {
  const pics = albumPics_(photos);
  lead.albumCount = pics.length;
  const msgId = sendLeadMessage_(lead);
  if (pics.length) {
    try {
      sendLeadAlbum_(pics, msgId);
    } catch (e) {
      log_('WARN', 'Telegram: фото', lead.id + ': ' + e.message + ' — повтор фото через 5 хв');
      queueTelegram_(lead.id, { need: 'photos', msgId: msgId });
    }
  }
  return msgId;
}

// ---------- Повтор надсилання ----------

function queueTelegram_(id, opts) {
  opts = opts || {};
  withLock_(function () {
    const q = jsonProp_('TG_QUEUE', []);
    const same = q.filter(function (x) {
      return x.id === id;
    })[0];
    if (same) {
      if (opts.need === 'all') same.need = 'all';
    } else q.push({ id: id, tries: 0, need: opts.need || 'all', msgId: opts.msgId || null });
    setJsonProp_('TG_QUEUE', q);
  });
}

/** З tick(): повторює надсилання заявок, на які Telegram не відповів. До 12 спроб (~1 год). */
function retryTelegramQueue_() {
  if (!jsonProp_('TG_QUEUE', []).length) return; // зазвичай порожньо — без блокування
  // Забираємо чергу під блокуванням, надсилаємо без нього, невдалі повертаємо назад (разом із новими, що з'явились).
  const q = withLock_(function () {
    const cur = jsonProp_('TG_QUEUE', []);
    if (cur.length) setJsonProp_('TG_QUEUE', []);
    return cur;
  });
  if (!q.length) return;
  // Заявка, на яку Telegram не відповів, може бути ще у «Вхідних».
  try {
    syncInbox_({ force: true });
  } catch (e) {
    log_('ERROR', 'Вхідні: перенесення', String(e));
  }
  const left = [];
  q.forEach(function (item) {
    try {
      const loc = locateLead_(item.id);
      if (!loc) throw new Error(item.id + ' ще немає в «Заявках» (див. «Вхідні»)');
      if (loc.dup)
        return log_('WARN', 'Telegram: повтор', item.id + ' — кілька рядків з цим номером, пропускаю');
      const lead = leadFromRow_(loc.sh, loc.row);
      const photos = lead.folderUrl ? photosFromFolderUrl_(lead.folderUrl) : [];
      if (item.need === 'photos') {
        sendLeadAlbum_(albumPics_(photos), item.msgId);
        log_('INFO', 'Telegram: повтор', item.id + ': фото надіслано');
      } else {
        const pics = albumPics_(photos);
        lead.albumCount = pics.length;
        const msgId = sendLeadMessage_(lead);
        item.need = 'photos';
        item.msgId = msgId;
        if (pics.length) sendLeadAlbum_(pics, msgId);
        log_('INFO', 'Telegram: повтор', item.id + ' надіслано');
      }
    } catch (e) {
      item.tries++;
      if (item.tries < 12) left.push(item);
      else log_('ERROR', 'Telegram: повтор', item.id + ' — не вдалося після 12 спроб: ' + e.message);
    }
  });
  if (left.length)
    withLock_(function () {
      const now = jsonProp_('TG_QUEUE', []);
      setJsonProp_('TG_QUEUE', left.concat(now));
    });
}

// ---------- Кнопки: getUpdates щохвилини ----------

/**
 * Єдиний регулярний тригер: перенесення черги заявок, кнопки Telegram і (раз на ~5 хв) tickJobs_().
 * Квота тригерів — сумарно на добу, а сам старт Apps Script коштує ~1 с, тож запусків має бути мало:
 * у робочий час — щохвилини, поза ним — раз на 10 хв; перемикається сам за графіком (switchMinuteTrigger_).
 * Порожній запуск не відкриває таблицю: один cache.getAll() і один getProperties() на все.
 * Відкриття таблиці — 4–5 с, хоч би що з неї читали. 25.12.2026 її відкривали всі запуски з tickJobs_(): кожен 5-й
 * удень і КОЖЕН уночі (~200 на добу по ~7 с). Тепер усе, що читає таблицю «про всяк випадок» («Налаштування», «Вхідні»,
 * нагадування, прайс), — в одному запуску на годину (heavy); між ними — лише коли справді є що робити.
 * Час кроків — у лог виконання; запуск довше 5 с — рядок WARN у «Журнал».
 */
function minuteTick() {
  const t0 = Date.now();
  const ms = {};
  const step = stepper_('minuteTick', ms);
  const now = new Date();
  let snap = { cache: {}, props: null };
  let due = true,
    heavy = false;
  const cfg = step('графік', function () {
    snap = {
      cache: CacheService.getScriptCache().getAll(TICK_CACHE_KEYS.concat(INBOX_CACHE_KEYS)) || {},
      props: props_().getProperties(),
    };
    const c = snap.cache;
    due = Date.now() - Number(c.tick_at || 0) >= TICK_JOBS_MS;
    heavy = due && Date.now() - Number(c.hour_at || 0) >= TICK_HEAVY_MS;
    try {
      return tickConfig_(heavy ? null : c.cfg);
    } catch (e) {
      if (!c.cfg) throw e;
      return tickConfig_(c.cfg); // таблиця не відповіла — графік із кешу
    }
  });
  // Графік не прочитався — працюємо як у робочий час і тригер не чіпаємо
  const fast = !cfg || minuteFast_(now, cfg.sched);
  const every = !cfg
    ? 1
    : step('тригер', function () {
        return switchMinuteTrigger_(fast, snap.props);
      });
  // Перемкнути не вдалося, тригер лишився щохвилинним: поза графіком працює лише кожна 10-та хвилина
  if (!fast && every !== 10 && kyivParts_(now).min % 10 !== 0)
    return tickReport_('minuteTick', t0, ms, 'поза графіком');
  const sync = step('заявки', function () {
    return syncInbox_({ snap: snap.props ? snap : null, force: heavy });
  });
  step('кнопки', function () {
    pollButtons_(snap.props);
  });
  if (due) tickJobs_(step, cfg, now, { heavy: heavy });
  return tickReport_(
    'minuteTick',
    t0,
    ms,
    (heavy ? 'щогодинний ' : '') + (sync && sync.ms ? JSON.stringify(sync.ms) : ''),
    heavy ? SLOW_HEAVY_MS : SLOW_MS,
  );
}

const TICK_JOBS_MS = 4.5 * 60000; // кожен 5-й щохвилинний запуск (з запасом на зсув старту) і кожен 10-хвилинний
const TICK_HEAVY_MS = 55 * 60000; // щогодинний запуск: усе, що читає таблицю про всяк випадок
const TICK_CACHE_KEYS = ['cfg', 'tick_at', 'hour_at'];
const SLOW_MS = 5000; // довший запуск — WARN у «Журнал»
const SLOW_HEAVY_MS = 15000; // щогодинний завжди відкриває таблицю: 5–10 с для нього — норма
const MINUTE_AHEAD_MS = 11 * 60000; // щохвилинний режим — за один 10-хвилинний запуск до відкриття

/** step(назва, fn): виконує крок, пише час у ms; виняток — у «Журнал», решта кроків виконується далі. */
function stepper_(name, ms) {
  return function (k, fn) {
    const t = Date.now();
    try {
      return fn();
    } catch (e) {
      log_('ERROR', name + ': ' + k, String((e && e.stack) || e));
    } finally {
      ms[k] = Date.now() - t;
    }
  };
}

/** Робочий час або за кілька хвилин до нього — тригер має працювати щохвилини. */
function minuteFast_(now, sched) {
  return isOpenAt_(now, sched) || isOpenAt_(new Date(now.getTime() + MINUTE_AHEAD_MS), sched);
}

/**
 * Раз на ~5 хв: повтор Telegram, відкладена перезбірка сайту — таблицю відкривають, лише коли є робота, —
 * і нагадування, якщо настав час (remind_at). opts.heavy — раз на годину: ще й прайс, а нагадування — без огляду на час.
 */
function tickJobs_(step, cfg, now, opts) {
  const heavy = !!(opts && opts.heavy);
  const cache = CacheService.getScriptCache();
  cache.put('tick_at', String(Date.now()), 3600);
  if (heavy) cache.put('hour_at', String(Date.now()), 7200);
  step('повтор Telegram', retryTelegramQueue_);
  step('нагадування', function () {
    cfg = cfg || tickConfig_();
    if (!cfg.remind || !isOpenAt_(now, cfg.sched)) return;
    if (!heavy && now.getTime() < Number(cache.get('remind_at') || 0)) return;
    // Позначка — до читання: заявка, перенесена під час нього, поставить свій, раніший час
    cache.put('remind_at', String(now.getTime() + REMIND_IDLE_MS), 21600);
    const next = sendReminders_(cfg.sched, now);
    if (next) remindBy_(next);
  });
  if (heavy) step('прайс', checkPricesChanged_);
  step('перезбірка', maybeDeploy_);
}

/**
 * Час кроків тригера: у лог виконання завжди, у «Журнал» — якщо запуск довший за slowMs (типово 5 с).
 * «Початок» — перший рядок обробника, «кінець» — останній. Різниця з «Виконаннями» Google — запуск середовища до
 * завантаження коду й дозапис таблиці після виходу: зсередини скрипту їх не видно. «Код» — глобальна ініціалізація.
 */
function tickReport_(name, t0, ms, extra, slowMs) {
  const total = Date.now() - t0;
  const text =
    'початок ' +
    fmtMs_(t0) +
    ', код ' +
    (t0 - BOOT_AT) +
    ' мс · разом ' +
    total +
    ' мс · ' +
    Object.keys(ms)
      .map(function (k) {
        return k + ' ' + ms[k];
      })
      .join(', ') +
    (extra ? ' · ' + extra : '');
  console.log(name + ': ' + text);
  // У «Журнал» — не частіше разу на годину для кожного тригера (у лог виконання — завжди)
  if (total > (slowMs || SLOW_MS)) {
    const cache = CacheService.getScriptCache();
    if (!cache.get('slow_' + name)) {
      cache.put('slow_' + name, '1', 3600);
      const t = Date.now();
      log_('WARN', name + ' повільно', text);
      console.log(name + ': запис у «Журнал» ' + (Date.now() - t) + ' мс, кінець ' + fmtMs_(Date.now()));
    }
  }
  return { total: total, ms: ms };
}

/** «04:03:12.051» за Києвом. */
function fmtMs_(t) {
  return fmtDate_(new Date(t), 'HH:mm:ss') + '.' + ('00' + (t % 1000)).slice(-3);
}

/** Ручний запуск (і старі тригери до setup()) — те саме, що minuteTick. */
function pollTelegram() {
  minuteTick();
}

/** Читання кнопок «Беру»/«Спам» (getUpdates). Як часто — вирішує minuteTick. props — уже прочитані властивості. */
function pollButtons_(props) {
  props = props || props_().getProperties();
  if (String(props.TG_BUTTONS || 'false').toLowerCase() !== 'true') return;
  // Без глобального блокування (воно потрібне записам заявок): від накладання запусків — позначка в кеші,
  // від повторної обробки — offset і кеш update_id у processUpdate_().
  const cache = CacheService.getScriptCache();
  if (cache.get('polling')) return;
  cache.put('polling', '1', 50);
  let updates = [];
  // Поодинокі збої мережі Google («Недійсна адреса», 25.12.2026 04:33) минають самі: один повтор, ERROR — після двох
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = tgApi_('getUpdates', {
        offset: Number(props.TG_OFFSET || 0) || undefined,
        timeout: 0,
        limit: 50,
        allowed_updates: ['callback_query'],
      });
      updates = res.result || [];
      break;
    } catch (e) {
      if (attempt === 2) log_('ERROR', 'Telegram: getUpdates', 'двічі поспіль: ' + e.message);
      else {
        console.log('getUpdates, спроба 1: ' + maskSecrets_(e.message));
        Utilities.sleep(1000);
      }
    }
  }
  updates.forEach(function (u) {
    try {
      processUpdate_(u);
    } catch (e) {
      log_('ERROR', 'Telegram: кнопка', e.message);
    }
  });
  cache.remove('polling');
}

/** Обробляє один update. Дедуплікація: offset + кеш оброблених update_id. */
function processUpdate_(u) {
  const cache = CacheService.getScriptCache();
  const key = 'tgupd_' + u.update_id;
  const done = withLock_(function () {
    if (cache.get(key)) return true;
    const off = Number(prop_('TG_OFFSET', '0'));
    if (u.update_id < off) return true;
    cache.put(key, '1', 21600);
    setProp_('TG_OFFSET', u.update_id + 1);
    return false;
  });
  if (done) return 'duplicate';
  if (u.callback_query) return handleCallback_(u.callback_query);
  return 'ignored';
}

function managerByTg_(from) {
  const id = String((from && from.id) || '');
  const m = getManagers_().filter(function (x) {
    return x.tgId && x.tgId === id;
  })[0];
  if (m) return m.name;
  return str_([from && from.first_name, from && from.last_name].filter(Boolean).join(' '), 60) || 'tg:' + id;
}

/**
 * Відповідь на натискання кнопки. Telegram чекає її лише кілька секунд, а ми опитуємо раз на хвилину,
 * тож «query is too old» — звичайна ситуація, а не помилка: обробку продовжуємо. Повертає true, якщо Telegram прийняв.
 */
function answerCallback_(id, text, alert) {
  try {
    tgApi_('answerCallbackQuery', { callback_query_id: id, text: text || '', show_alert: !!alert });
    return true;
  } catch (e) {
    console.log('answerCallbackQuery: ' + e.message);
    return false;
  }
}

function handleCallback_(cq) {
  const m = String(cq.data || '').match(/^(take|spam):((?:RK|EQ)-\d{4}-\d{4,})$/);
  if (!m) {
    answerCallback_(cq.id);
    return 'bad-data';
  }
  // Лише з групи менеджерів: переслане кудись повідомлення з кнопками не має керувати заявками.
  const chatId = String((cq.message && cq.message.chat && cq.message.chat.id) || '');
  if (chatId !== String(prop_('TG_CHAT_ID'))) {
    answerCallback_(cq.id, 'Кнопки працюють лише в групі менеджерів');
    log_('WARN', 'Telegram: кнопка з чужого чату', chatId + ' · ' + String(cq.data || '').slice(0, 40));
    return 'foreign-chat';
  }
  // Якщо в «Довідниках» вказано Telegram id менеджерів — натискати можуть лише вони.
  const mans = getManagers_().filter(function (x) {
    return x.tgId;
  });
  if (
    mans.length &&
    !mans.some(function (x) {
      return x.tgId === String((cq.from && cq.from.id) || '');
    })
  ) {
    answerCallback_(cq.id, 'Лише для менеджерів із «Довідників»');
    return 'not-manager';
  }
  const action = m[1],
    id = m[2];
  const who = managerByTg_(cq.from);
  const now = new Date();
  let answer = '',
    result = '';

  let synced = null;
  const lead = withLock_(
    function () {
      let loc = locateLead_(id);
      // Свіжа заявка може бути ще у «Вхідних» (переносяться щохвилини) — переносимо зараз і шукаємо знову.
      if (!loc) {
        synced = syncInboxLocked_({ force: true });
        loc = locateLead_(id);
      }
      if (!loc) {
        answer = 'Заявку ' + id + ' не знайдено';
        result = 'not-found';
        return null;
      }
      if (loc.dup) {
        answer = 'Знайдено кілька заявок з номером ' + id + ' — нічого не змінено, перевірте таблицю';
        result = 'dup-id';
        return null;
      }
      const isEq = loc.sh.getName() === SH.EQUIP;
      const C = isEq ? EC : LC;
      const l = leadFromRow_(loc.sh, loc.row);
      if (action === 'take') {
        if (l.manager) {
          answer = 'Вже взяв ' + l.manager;
          result = 'already';
          return l;
        }
        loc.sh.getRange(loc.row, C.manager).setValue(who);
        if (!isEq && !(l.taken instanceof Date)) loc.sh.getRange(loc.row, LC.taken).setValue(now);
        if (l.status === 'Нова' || !l.status)
          loc.sh.getRange(loc.row, C.status).setValue(isEq ? 'Консультація' : "Зв'язались");
        loc.sh.getRange(loc.row, C.modified).setValue(now);
        answer = 'Заявка ' + id + ' ваша';
        result = 'taken';
      } else {
        if (isEq) {
          answer = 'Для обладнання статусу «Спам» немає — поставте «Відмова» в таблиці';
          result = 'no-spam-eq';
          return l;
        }
        loc.sh.getRange(loc.row, C.status).setValue('Спам');
        loc.sh.getRange(loc.row, C.modified).setValue(now);
        answer = 'Позначено як спам';
        result = 'spam';
      }
      return l;
    },
    { flush: true },
  );
  if (synced) inboxAlerts_(synced);

  const answered = answerCallback_(cq.id, answer, result === 'already' || result === 'dup-id');
  // Кнопки читаються раз на хвилину, тож спливаюче «Вже взяв …» Telegram часто вже не покаже —
  // тоді відповідаємо коротким повідомленням під заявкою.
  // Дубль номера — завжди повідомленням у групу: це треба виправити в таблиці.
  if (((!answered && result === 'already') || result === 'dup-id') && cq.message) {
    try {
      tgApi_('sendMessage', {
        chat_id: cq.message.chat.id,
        reply_to_message_id: cq.message.message_id,
        text: 'ℹ️ ' + id + ': ' + answer,
      });
    } catch (e) {
      log_('WARN', 'Telegram: «Вже взяв»', e.message);
    }
  }
  if (lead && (result === 'taken' || result === 'spam') && cq.message) {
    const mins = Math.max(0, Math.round((now - lead.created) / 60000));
    const tail =
      result === 'taken'
        ? '\n\n✅ Взяв ' + escHtml_(who) + ' о ' + fmtDate_(now, 'HH:mm') + ' (за ' + mins + ' хв)'
        : '\n\n🚫 Спам — позначив ' + escHtml_(who) + ' о ' + fmtDate_(now, 'HH:mm');
    try {
      tgApi_('editMessageText', {
        chat_id: cq.message.chat.id,
        message_id: cq.message.message_id,
        text: buildLeadMessage_(lead) + tail,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: leadKeyboard_(lead, false),
      });
    } catch (e) {
      log_('WARN', 'Telegram: editMessageText', e.message);
    }
  }
  log_('INFO', 'Telegram: кнопка', action + ' ' + id + ' — ' + who + ' — ' + result);
  return result;
}

// ---------- Нагадування ----------

const REMIND_AFTER_MIN = 15; // робочих хвилин без відповідального
const REMIND_IDLE_MS = 2 * 3600000; // нема про що нагадувати — чекаємо на нову заявку або щогодинний запуск

/** Перевірити нагадування не пізніше ніж о ts (кеш remind_at): раніший час не відсуваємо. */
function remindBy_(ts) {
  const cache = CacheService.getScriptCache();
  const cur = cache.get('remind_at');
  if (cur === null || cur === undefined) return; // позначки немає — найближчі роботи тика й так перевірять
  if (ts < Number(cur)) cache.put('remind_at', String(ts), 21600);
}

/**
 * Нагадування: «Нова» без відповідального понад 15 робочих хвилин — одне повідомлення на заявку.
 * Одне читання колонок від «№» до «Відповідальний» на аркуш, усі рядки: нові заявки пишуться знизу.
 * Не старші за один робочий день: рахуємо робочі хвилини, а не добу за годинником, інакше заявки з п'ятниці ввечері
 * й вихідних у понеділок були б уже «старі» і лишились би без нагадування.
 * Повертає час (мс), коли варто перевірити знову, або 0, якщо чекати нема на що.
 */
function sendReminders_(sched, now) {
  const dayMin = Math.max.apply(
    null,
    sched.map(function (x) {
      return x ? x.end - x.start : 0;
    }),
  );
  const reminded = jsonProp_('TG_REMINDED', []);
  let changed = false,
    next = 0;
  const wait = function (min) {
    const at = now.getTime() + min * 60000;
    if (!next || at < next) next = at;
  };
  [
    [SH.LEADS, LC],
    [SH.EQUIP, EC],
  ].forEach(function (t) {
    const sh = sheet_(t[0]),
      C = t[1],
      last = sh.getLastRow();
    if (last < 2) return;
    sh.getRange(2, 1, last - 1, Math.max(C.status, C.manager))
      .getValues()
      .forEach(function (r, i) {
        const id = r[C.id - 1],
          created = r[C.created - 1];
        if (!id || r[C.status - 1] !== 'Нова' || r[C.manager - 1]) return;
        if (!(created instanceof Date) || now - created > 8 * 86400000 || reminded.indexOf(id) >= 0) return;
        const wm = workingMinutesBetween_(created, now, sched);
        if (wm < REMIND_AFTER_MIN) return wait(REMIND_AFTER_MIN - wm);
        if (wm > dayMin) return;
        const lead = leadFromRow_(sh, i + 2);
        try {
          tgApi_('sendMessage', {
            chat_id: prop_('TG_CHAT_ID'),
            parse_mode: 'HTML',
            disable_web_page_preview: true,
            text:
              '⏰ <b>' +
              escHtml_(id) +
              '</b> без відповідального вже ' +
              wm +
              ' хв робочого часу\n\n' +
              buildLeadMessage_(lead),
            reply_markup: leadKeyboard_(lead, true),
          });
          reminded.push(id);
          changed = true;
        } catch (e) {
          log_('WARN', 'Telegram: нагадування', id + ': ' + e.message);
          wait(0);
        }
      });
  });
  if (changed) setJsonProp_('TG_REMINDED', reminded.slice(-300));
  return next;
}

// ---------- Ранкове зведення ----------

function morningSummary() {
  if (!featureOn_('Ранкове зведення')) return;
  const sched = getSchedule_();
  const now = new Date();
  if (!sched[kyivParts_(now).dow]) return; // вихідний
  tgApi_('sendMessage', {
    chat_id: prop_('TG_CHAT_ID'),
    text: buildMorningSummary_(now),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  });
  log_('INFO', 'Ранкове зведення', 'надіслано');
}

function buildMorningSummary_(now) {
  const today = fmtDate_(now, 'yyyy-MM-dd');
  const yesterday = fmtDate_(new Date(now.getTime() - 86400000), 'yyyy-MM-dd');
  const noManager = [],
    overdue = [],
    dueToday = [];
  let deals = 0,
    kg = 0,
    sum = 0;
  [
    [SH.LEADS, LEAD_COLS, LC],
    [SH.EQUIP, EQ_COLS, EC],
  ].forEach(function (t) {
    const sh = sheet_(t[0]),
      C = t[2],
      last = sh.getLastRow();
    if (last < 2) return;
    sh.getRange(2, 1, last - 1, t[1].length)
      .getValues()
      .forEach(function (r) {
        const id = r[C.id - 1],
          st = r[C.status - 1];
        if (!id) return;
        if (st === 'Нова' && !r[C.manager - 1]) noManager.push(id);
        if (C.nextContact && r[C.nextContact - 1] instanceof Date && LEAD_ACTIVE.indexOf(st) >= 0) {
          const d = fmtDate_(r[C.nextContact - 1], 'yyyy-MM-dd');
          const label = id + (r[C.manager - 1] ? ' (' + r[C.manager - 1] + ')' : '');
          if (d < today) overdue.push(label);
          else if (d === today) dueToday.push(label);
        }
        if (
          C.paidAt &&
          st === 'Оплачено' &&
          r[C.paidAt - 1] instanceof Date &&
          fmtDate_(r[C.paidAt - 1], 'yyyy-MM-dd') === yesterday
        ) {
          deals++;
          kg += num_(r[C.factWeight - 1]) || 0;
          sum += num_(r[C.amount - 1]) || 0;
        }
      });
  });
  const list = function (a) {
    return a.length
      ? a.slice(0, 15).map(escHtml_).join(', ') + (a.length > 15 ? ' …ще ' + (a.length - 15) : '')
      : '—';
  };
  return [
    '☀️ <b>Зведення на ' + fmtDate_(now, 'dd.MM.yyyy') + '</b>',
    '',
    '🟠 Нові без відповідального: <b>' + noManager.length + '</b>\n' + list(noManager),
    '⏰ Прострочений «Наступний контакт»: <b>' + overdue.length + '</b>\n' + list(overdue),
    '📅 Контакт сьогодні: <b>' + dueToday.length + '</b>\n' + list(dueToday),
    '💰 Учора угод: <b>' +
      deals +
      '</b> · ' +
      (kg / 1000).toFixed(2).replace('.', ',') +
      ' т · ' +
      fmtInt_(sum) +
      ' ₴',
  ].join('\n');
}
