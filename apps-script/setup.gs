/**
 * setup.gs — створення й оновлення структури таблиці (ідемпотентно),
 * меню, тригери, налаштування й довідники.
 *
 * setup() можна запускати скільки завгодно разів: дані не видаляються,
 * заголовки не перезаписуються, форматування/перевірки/захист перевстановлюються.
 */

const PROT_PREFIX = 'RK:';

// Оформлення всіх таблиць (лише літерали: setup.gs завантажується раніше за util.gs).
const THEME = {
  font: 'Roboto',
  head: '#1f3b57', // заголовок таблиці
  headText: '#ffffff',
  band: '#f3f6fa', // кожен другий рядок
  service: '#eef1f4', // службові колонки (заповнює скрипт)
  accent: '#e8f0fe', // плашки на «Інструкції»
};

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Ресурс Кабель')
    .addItem('Оновити структуру (setup)', 'setup')
    .addItem('Перевірити налаштування (checkConfig)', 'checkConfig')
    .addItem('Увімкнути / оновити тригери', 'installTriggers')
    .addItem('Оновити заявки зараз', 'syncInboxNow')
    .addSeparator()
    .addItem('Імпортувати прайс', 'importPrices')
    .addItem('Перевірити прайс зараз', 'syncPricesNow')
    .addItem('Перезібрати сайт зараз', 'deployNow')
    .addSeparator()
    .addItem('Резервна копія зараз', 'weeklyBackup')
    .addItem('Знеособити старі відмови/спам', 'anonymizeOld')
    .addToUi();
}

function setup() {
  withLock_(
    function () {
      const ss = ss_();
      if (!ss)
        throw new Error(
          "Скрипт не прив'язаний до таблиці: відкрийте таблицю → Розширення → Apps Script і запускайте setup звідти.",
        );
      // Бажані, але не обов'язкові налаштування: якщо Google відмовить — пишемо в «Журнал» і йдемо далі.
      const soft = function (label, fn) {
        try {
          fn();
        } catch (e) {
          log_('WARN', 'setup: ' + label, String((e && e.message) || e));
        }
      };
      soft('часовий пояс', function () {
        ss.setSpreadsheetTimeZone(TZ);
      });
      soft('мова таблиці', function () {
        ss.setSpreadsheetLocale('uk_UA');
      });
      soft('перерахунок щохвилини', function () {
        // MINUTE = «При зміні та щохвилини» (константи ON_CHANGE_AND_MINUTE не існує)
        ss.setRecalculationInterval(SpreadsheetApp.RecalculationInterval.MINUTE);
      });

      // Кожен крок підписаний: у разі помилки видно, на якому аркуші вона сталась.
      const step = function (label, fn) {
        try {
          fn();
        } catch (e) {
          throw new Error('setup, крок «' + label + '»: ' + ((e && e.message) || e));
        }
      };
      step('Журнал', function () {
        setupLog_(ss);
      });
      step('Довідники', function () {
        setupDict_(ss);
      });
      step('Налаштування', function () {
        setupSettings_(ss);
      });
      step('Заявки', function () {
        setupLeads_(ss);
      });
      step('Обладнання', function () {
        setupEquip_(ss);
      });
      step('Вхідні', function () {
        setupInbox_(ss);
      });
      step('Інструкція', function () {
        setupHelp_(ss);
      });
      step('Прайс', function () {
        setupPrices_(ss);
      });
      step('Історія цін', function () {
        setupPriceHistory_(ss);
      });
      step('Дашборд', function () {
        setupDashboard_(ss);
      });
      step('Папки на Drive', function () {
        ensureFolders_();
      });
      try {
        setupFilterViews_(ss);
      } catch (e) {
        log_('WARN', 'setup: filter views', String(e));
      }
      removeEmptyDefaultSheet_(ss);
      orderSheets_(ss);
    },
    { timeout: 60000, flush: true },
  );
  try {
    CacheService.getScriptCache().remove('cfg');
    ensureMinuteTrigger_();
  } catch (e) {
    log_('WARN', 'setup: тригер minuteTick', String((e && e.message) || e));
  }
  log_('INFO', 'setup', 'Структуру таблиці перевірено/оновлено');
  toast_('Структуру оновлено. Далі: checkConfig() і installTriggers().', 'setup()');
}

// ---------- Загальні помічники ----------

function ensureSheet_(ss, name) {
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

function ensureMinRows_(sh, n) {
  if (sh.getMaxRows() < n) sh.insertRowsAfter(sh.getMaxRows(), n - sh.getMaxRows());
}
function ensureMinCols_(sh, n) {
  if (sh.getMaxColumns() < n) sh.insertColumnsAfter(sh.getMaxColumns(), n - sh.getMaxColumns());
}

/** Пише заголовки лише в порожні клітинки; розбіжності — у журнал, без перезапису. */
function ensureHeaders_(sh, cols, headerRow) {
  ensureMinCols_(sh, cols.length);
  const range = sh.getRange(headerRow, 1, 1, cols.length);
  const cur = range.getValues()[0];
  const formulas = range.getFormulas()[0];
  cols.forEach(function (c, i) {
    if (formulas[i]) return; // заголовок-формула (ARRAYFORMULA) — не чіпаємо
    if (cur[i] === '' || cur[i] === null) sh.getRange(headerRow, i + 1).setValue(c.h);
    else if (String(cur[i]) !== c.h)
      log_(
        'WARN',
        'setup: заголовок',
        sh.getName() + '!' + colLetter_(i + 1) + ': «' + cur[i] + '» замість «' + c.h + '» — не змінюю',
      );
  });
}

function styleHeader_(sh, headerRow, n) {
  sh.getRange(headerRow, 1, 1, n)
    .setFontFamily(THEME.font)
    .setFontSize(10)
    .setFontWeight('bold')
    .setFontColor(THEME.headText)
    .setBackground(THEME.head)
    .setWrap(true)
    .setVerticalAlignment('middle')
    .setHorizontalAlignment('center');
  sh.setRowHeight(headerRow, 44);
  sh.setFrozenRows(headerRow);
}

/** Підказки до заголовків (видно, якщо навести курсор). opts.hints у applyTable_ — для інших таблиць. */
function leadHints_() {
  return {
    id: 'Номер заявки: RK-рік-номер (обладнання — EQ-…). Ставить скрипт.',
    created: 'Коли заявка надійшла. Ставить скрипт.',
    source: 'Звідки клієнт: форма сайту, дзвінок, месенджер… Для ручних заявок — оберіть зі списку.',
    utm: 'Рекламна мітка з посилання: джерело / канал / кампанія. Ставить скрипт.',
    type: 'Фізособа чи компанія.',
    name: "Ім'я клієнта.",
    phone: 'Телефон у форматі +380XXXXXXXXX.',
    company: 'Назва компанії (якщо клієнт — компанія).',
    city: 'Місто або адреса, звідки забрати.',
    group: 'Що клієнт здає — група послуг зі списку («Довідники»).',
    weight: 'Вага зі слів клієнта, кг.',
    pickup: 'Клієнт просить вивіз.',
    photos: 'Посилання «📁 N фото» на папку з фото на Google Диску (доступна лише вам). Ставить скрипт.',
    status: 'Етап роботи із заявкою. «Відмова» — обов’язково з причиною.',
    manager: 'Хто веде заявку. Ставить кнопка «Беру» в Telegram або оберіть вручну.',
    taken: 'Коли взяли в роботу. Ставиться саме при «Беру» або першій зміні статусу.',
    respMin: 'Хвилин від заявки до «Взято в роботу». Рахує формула — не вводьте нічого.',
    offer: 'Ціна, яку запропонували клієнту, грн/кг.',
    factWeight: 'Вага після зважування, кг.',
    amount: 'Скільки сплачено клієнту. Заповніть при статусі «Оплачено».',
    reason: 'Чому відмова — обов’язково при статусі «Відмова».',
    nextContact: 'Коли зв’язатися знову.',
    comment: 'Коментар клієнта з сайту й нотатки менеджера.',
    page: 'Сторінка сайту, мова й сайт, з якого прийшов клієнт. Ставить скрипт.',
    modified: 'Остання зміна рядка. Ставить скрипт.',
    paidAt: 'Коли статус став «Оплачено». Ставить скрипт.',
    model: 'Модель обладнання, якою цікавиться клієнт.',
    kpSum: 'Сума комерційної пропозиції.',
    kpDate: 'Коли надіслали комерційну пропозицію.',
  };
}
function priceHints_() {
  return {
    price: 'Одна ціна за кг. Для діапазону заповніть «Від» і «До» замість неї.',
    from: 'Ціна «від», грн/кг.',
    to: 'Ціна «до», грн/кг. Має бути не менша за «Від».',
    nameUk: 'Назва позиції на українській версії сайту.',
    group: 'Група послуг (розділ сайту) — зі списку.',
    show: 'Зніміть прапорець, щоб сховати позицію з сайту, не видаляючи рядок.',
    home: 'Показувати на головній сторінці.',
    noteUk: 'Короткий текст біля ціни або замість неї (напр. «Договірна»).',
    nameRu: 'Назва на російській версії сайту.',
    noteRu: 'Примітка на російській версії сайту.',
    sort: 'Порядок у групі: менше число — вище.',
    id: 'Службовий ID позиції. Ставить скрипт — не змінюйте й не копіюйте.',
    card: 'Показувати цю ціну на картці послуги.',
  };
}

/** Видаляє наші захисти (описані префіксом RK:) на аркуші. */
function clearOwnProtections_(sh) {
  sh.getProtections(SpreadsheetApp.ProtectionType.RANGE).forEach(function (p) {
    if (String(p.getDescription()).indexOf(PROT_PREFIX) === 0) p.remove();
  });
  sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (p) {
    if (String(p.getDescription()).indexOf(PROT_PREFIX) === 0) p.remove();
  });
}

function protectWarn_(range, desc) {
  range
    .protect()
    .setDescription(PROT_PREFIX + ' ' + desc)
    .setWarningOnly(true);
}

/**
 * Стандартне оформлення таблиці: заголовок, ширини, формати, сірі службові колонки,
 * випадні списки, чергування рядків, автофільтр, захист службових колонок.
 */
function applyTable_(sh, cols, headerRow, opts) {
  opts = opts || {};
  const n = cols.length;
  ensureMinRows_(sh, opts.minRows || 1000);
  const first = headerRow + 1;
  const rows = sh.getMaxRows() - headerRow;
  styleHeader_(sh, headerRow, n);
  sh.getRange(first, 1, rows, n).setFontFamily(THEME.font);
  const hints = opts.hints || leadHints_();
  sh.getRange(headerRow, 1, 1, n).setNotes([
    cols.map(function (c) {
      return hints[c.k] || '';
    }),
  ]);
  clearOwnProtections_(sh);
  protectWarn_(sh.getRange(headerRow, 1, 1, n), 'заголовки');

  cols.forEach(function (c, i) {
    const col = i + 1;
    sh.setColumnWidth(col, c.w);
    const r = sh.getRange(first, col, rows, 1);
    if (c.f) r.setNumberFormat(c.f);
    if (c.p) {
      r.setBackground(THEME.service);
      // Захист — від рядка заголовка, щоб покривав і рядки, вставлені вручну одразу під ним.
      protectWarn_(
        sh.getRange(headerRow, col, rows + 1, 1),
        'службова колонка «' + c.h + '» — заповнює скрипт',
      );
    }
    let rule = null;
    if (c.list) {
      const nr = sh.getParent().getRangeByName(c.list);
      if (nr)
        rule = SpreadsheetApp.newDataValidation()
          .requireValueInRange(nr, true)
          // «Відповідальний» може поставити бот іменем з Telegram, навіть якщо менеджера ще немає в «Довідниках»:
          // тоді лише попередження, а не відмова (інакше «Беру» не спрацює).
          .setAllowInvalid(c.list === 'LIST_MANAGERS')
          .setHelpText('Оберіть зі списку («Довідники»)')
          .build();
    } else if (c.check) {
      rule = SpreadsheetApp.newDataValidation().requireCheckbox().build();
    } else if (c.num) {
      rule = SpreadsheetApp.newDataValidation()
        .requireNumberGreaterThanOrEqualTo(0)
        .setAllowInvalid(false)
        .setHelpText('Число ≥ 0')
        .build();
    } else if (c.date) {
      rule = SpreadsheetApp.newDataValidation()
        .requireDate()
        .setAllowInvalid(false)
        .setHelpText('Дата')
        .build();
    } else if (c.phone) {
      const L = colLetter_(col);
      rule = SpreadsheetApp.newDataValidation()
        .requireFormulaSatisfied(
          lf_('=OR(' + L + first + '="",REGEXMATCH(TO_TEXT(' + L + first + '),"^\\+380\\d{9}$"))'),
        )
        .setAllowInvalid(false)
        .setHelpText('Формат: +380XXXXXXXXX')
        .build();
    }
    if (rule) r.setDataValidation(rule);
    else r.clearDataValidations();
  });

  // Чергування кольорів рядків — теж від рядка заголовка (його колір задано явно й він не зміниться).
  sh.getBandings().forEach(function (b) {
    b.remove();
  });
  // Заголовок — частина чергування (setHeaderRowColor): інакше колір чергування перекриває фон заголовка,
  // і білий текст на білому стає невидимим (так «зникли» назви колонок, 24.12.2026).
  sh.getRange(headerRow, 1, rows + 1, n)
    .applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY, true, false)
    .setHeaderRowColor(THEME.head)
    .setFirstRowColor('#ffffff')
    .setSecondRowColor(THEME.band);
  sh.getRange(first, 1, rows, n).setVerticalAlignment('middle');

  // Автофільтр.
  const f = sh.getFilter();
  if (!f) sh.getRange(headerRow, 1, sh.getMaxRows() - headerRow + 1, n).createFilter();
}

// ---------- Журнал ----------

function setupLog_(ss) {
  const sh = ensureSheet_(ss, SH.LOG);
  ensureHeaders_(sh, LOG_COLS, 1);
  applyTable_(sh, LOG_COLS, 1, { minRows: 200 });
  sh.setTabColor('#999999');
}

// ---------- Довідники ----------

// Розкладка аркуша «Довідники»: кожен список — у своїх колонках, іменовані діапазони рядки 2..60.
// Функції, а не константи: Apps Script завантажує файли за абеткою (setup.gs раніше за util.gs),
// тож константи з util.gs (GROUPS_DEFAULT, SOURCES, TZ…) на верхньому рівні тут ще не визначені.
function dictLayout_() {
  return [
    {
      col: 1,
      headers: ['Група: slug (= URL сайту)', 'Назва (UK)', 'Назва (RU)', 'Порядок'],
      rows: GROUPS_DEFAULT,
      named: { LIST_GROUPS: 2 },
    },
    {
      col: 6,
      headers: ["Менеджер: ім'я", 'Email', 'Telegram user id'],
      rows: [],
      named: { LIST_MANAGERS: 1 },
    },
    {
      col: 10,
      headers: ['Джерела'],
      rows: SOURCES.map(function (s) {
        return [s];
      }),
      named: { LIST_SOURCES: 1 },
    },
    {
      col: 12,
      headers: ['Статуси заявок'],
      rows: LEAD_STATUSES.map(function (s) {
        return [s];
      }),
      named: { LIST_STATUSES: 1 },
    },
    {
      col: 14,
      headers: ['Статуси обладнання'],
      rows: EQ_STATUSES.map(function (s) {
        return [s];
      }),
      named: { LIST_EQ_STATUSES: 1 },
    },
    {
      col: 16,
      headers: ['Причини відмови'],
      rows: REASONS.map(function (s) {
        return [s];
      }),
      named: { LIST_REASONS: 1 },
    },
    {
      col: 18,
      headers: ['Тип клієнта'],
      rows: CLIENT_TYPES.map(function (s) {
        return [s];
      }),
      named: { LIST_TYPES: 1 },
    },
  ];
}
const DICT_LAST_ROW = 60;

function setupDict_(ss) {
  const sh = ensureSheet_(ss, SH.DICT);
  ensureMinRows_(sh, DICT_LAST_ROW);
  ensureMinCols_(sh, 20);
  clearOwnProtections_(sh);
  dictLayout_().forEach(function (b) {
    const n = b.headers.length;
    const head = sh.getRange(1, b.col, 1, n);
    if (
      head.getValues()[0].every(function (v) {
        return v === '';
      })
    )
      head.setValues([b.headers]);
    head.setFontWeight('bold').setFontColor('#ffffff').setBackground('#1f4e78').setWrap(true);
    const firstCell = sh.getRange(2, b.col).getValue();
    if (firstCell === '' && b.rows.length) sh.getRange(2, b.col, b.rows.length, n).setValues(b.rows);
    for (let i = 0; i < n; i++) sh.setColumnWidth(b.col + i, i === 0 ? 170 : 150);
    Object.keys(b.named).forEach(function (name) {
      const r = sh.getRange(2, b.col + b.named[name] - 1, DICT_LAST_ROW - 1, 1);
      ss.setNamedRange(name, r);
    });
  });
  // Telegram id — як текст, щоб не губились великі числа.
  sh.getRange(2, 8, DICT_LAST_ROW - 1, 1).setNumberFormat('@');
  protectWarn_(
    sh.getRange(2, 1, DICT_LAST_ROW - 1, 1),
    'slug груп збігаються з URL сайту — змінювати обережно',
  );
  sh.setRowHeight(1, 40);
  sh.setFrozenRows(1);
  sh.setTabColor('#6aa84f');
}

/** Групи з «Довідників»: [{slug, uk, ru, sort}] */
function getGroups_() {
  const sh = sheet_(SH.DICT);
  return sh
    .getRange(2, 1, DICT_LAST_ROW - 1, 4)
    .getValues()
    .filter(function (r) {
      return r[0] !== '' && r[1] !== '';
    })
    .map(function (r, i) {
      return {
        slug: String(r[0]).trim(),
        uk: String(r[1]).trim(),
        ru: String(r[2] || r[1]).trim(),
        sort: num_(r[3]) || i + 1,
      };
    });
}
function groupBySlug_(slug) {
  const g = getGroups_();
  return (
    g.filter(function (x) {
      return x.slug === slug;
    })[0] ||
    g.filter(function (x) {
      return x.slug === OTHER_GROUP_SLUG;
    })[0] || { slug: OTHER_GROUP_SLUG, uk: 'Інше', ru: 'Другое', sort: 99 }
  );
}

/** Менеджери: [{name, email, tgId}] */
function getManagers_() {
  const sh = sheet_(SH.DICT);
  return sh
    .getRange(2, 6, DICT_LAST_ROW - 1, 3)
    .getValues()
    .filter(function (r) {
      return r[0] !== '';
    })
    .map(function (r) {
      return {
        name: String(r[0]).trim(),
        email: String(r[1]).trim().toLowerCase(),
        tgId: String(r[2]).trim(),
      };
    });
}

// ---------- Налаштування ----------

const DAYS_UK = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
// Лише для порожніх «Налаштувань» (нова таблиця): щодня 08:00–20:00. Діє те, що записано в аркуші.
const SCHEDULE_DEFAULT = DAYS_UK.map(function () {
  return ['08:00', '20:00'];
});
function settingsRows_() {
  return [
    ['Часовий пояс', TZ, 'Лише для довідки; змінювати не треба'],
    ['ID папки фото', '', 'Створюється setup() автоматично; фото без публічного доступу'],
    ['ID папки резервних копій', '', 'Створюється setup() автоматично'],
    ['Нагадування 15 хв', true, 'Одне повторне повідомлення про «Нову» без відповідального'],
    ['Ранкове зведення', true, 'О 08:00 у робочі дні'],
    ['Перезбірка сайту', true, 'Виклик Vercel Deploy Hook після зміни прайсу (не частіше ніж раз на 15 хв)'],
    ['Резервні копії', true, 'Щонеділі о 03:00, зберігаються 8 останніх'],
  ];
}
const SETTINGS_FIRST_ROW = 14;

function setupSettings_(ss) {
  const sh = ensureSheet_(ss, SH.SETTINGS);
  ensureMinRows_(sh, 40);
  clearOwnProtections_(sh);
  sh.getRange('A1')
    .setValue('Графік роботи (час — текстом «08:00»; порожньо = вихідний)')
    .setFontWeight('bold');
  const head = sh.getRange('A2:C2');
  head
    .setValues([['День', 'Початок', 'Кінець']])
    .setFontWeight('bold')
    .setBackground('#1f4e78')
    .setFontColor('#ffffff');
  const sched = sh.getRange('A3:C9');
  if (sh.getRange('A3').getValue() === '') {
    sched.setNumberFormat('@');
    sched.setValues(
      DAYS_UK.map(function (d, i) {
        return [d, SCHEDULE_DEFAULT[i][0], SCHEDULE_DEFAULT[i][1]];
      }),
    );
  }
  sh.getRange('B3:C9')
    .setNumberFormat('@')
    .setDataValidation(
      SpreadsheetApp.newDataValidation()
        .requireFormulaSatisfied(lf_('=OR(B3="",REGEXMATCH(TO_TEXT(B3),"^([01]\\d|2[0-3]):[0-5]\\d$"))'))
        .setAllowInvalid(false)
        .setHelpText('Час у форматі 08:00 або порожньо')
        .build(),
    );
  protectWarn_(sh.getRange('A3:A9'), 'дні тижня');

  sh.getRange('A11').setValue('Зараз робочий час').setFontWeight('bold');
  sh.getRange('B11').setFormula(
    lf_(
      '=IFERROR(LET(d,WEEKDAY(NOW(),2),s,INDEX($B$3:$B$9,d),e,INDEX($C$3:$C$9,d),t,MOD(NOW(),1),AND(s<>"",e<>"",t>=TIMEVALUE(s),t<TIMEVALUE(e))),FALSE)',
    ),
  );
  ss.setNamedRange('WORK_OPEN_NOW', sh.getRange('B11'));
  protectWarn_(sh.getRange('A11:B11'), 'формула робочого часу');

  sh.getRange(SETTINGS_FIRST_ROW - 1, 1, 1, 3)
    .setValues([['Параметр', 'Значення', 'Опис']])
    .setFontWeight('bold')
    .setBackground('#1f4e78')
    .setFontColor('#ffffff');
  const existing = sh
    .getRange(SETTINGS_FIRST_ROW, 1, 30, 1)
    .getValues()
    .map(function (r) {
      return String(r[0]);
    });
  // Застарілий параметр: заявки тепер завжди дописуються знизу (через «Вхідні»), нові зверху — фільтр «Нові зверху».
  const stale = existing.indexOf('Нові заявки зверху');
  if (stale >= 0) {
    sh.getRange(SETTINGS_FIRST_ROW + stale, 1, 1, 3).clearContent();
    sh.getRange(SETTINGS_FIRST_ROW + stale, 2).clearDataValidations();
    existing[stale] = '';
  }
  settingsRows_().forEach(function (row) {
    if (existing.indexOf(row[0]) >= 0) return;
    let r = SETTINGS_FIRST_ROW;
    while (sh.getRange(r, 1).getValue() !== '') r++;
    sh.getRange(r, 1, 1, 3).setValues([row]);
    if (typeof row[1] === 'boolean') sh.getRange(r, 2).insertCheckboxes().setValue(row[1]);
    existing.push(row[0]);
  });
  sh.getRange(SETTINGS_FIRST_ROW + 30, 1)
    .setValue('Секрети (токени, ключі) тут НЕ зберігати — лише у Script Properties.')
    .setFontColor('#cc0000');
  sh.setColumnWidth(1, 220);
  sh.setColumnWidth(2, 260);
  sh.setColumnWidth(3, 480);
  sh.setTabColor('#999999');
}

function getSetting_(label, def) {
  const sh = ss_().getSheetByName(SH.SETTINGS);
  if (!sh) return def;
  const vals = sh.getRange(SETTINGS_FIRST_ROW, 1, 30, 2).getValues();
  for (let i = 0; i < vals.length; i++)
    if (String(vals[i][0]) === label) return vals[i][1] === '' ? def : vals[i][1];
  return def;
}
function setSetting_(label, value) {
  const sh = sheet_(SH.SETTINGS);
  const vals = sh.getRange(SETTINGS_FIRST_ROW, 1, 30, 1).getValues();
  for (let i = 0; i < vals.length; i++)
    if (String(vals[i][0]) === label) {
      sh.getRange(SETTINGS_FIRST_ROW + i, 2).setValue(value);
      return;
    }
}
function featureOn_(label) {
  return getSetting_(label, true) === true;
}

/** Графік: індекс 1..7 (Пн..Нд) → {start, end} у хвилинах або null. */
function getSchedule_() {
  const out = [null];
  const sh = ss_().getSheetByName(SH.SETTINGS);
  const vals = sh ? sh.getRange('B3:C9').getDisplayValues() : SCHEDULE_DEFAULT;
  for (let i = 0; i < 7; i++) {
    const s = hhmmToMin_(vals[i][0]),
      e = hhmmToMin_(vals[i][1]);
    out.push(s !== null && e !== null && e > s ? { start: s, end: e } : null);
  }
  return out;
}

/**
 * Те, що minuteTick потребує з «Налаштувань»: { sched, remind }. Читання відкриває таблицю, тож беремо з кешу:
 * він скидається при зміні аркуша, а раз на годину minuteTick перечитує аркуш сам. hit — уже прочитане з кешу.
 */
function tickConfig_(hit) {
  if (hit)
    try {
      return JSON.parse(hit);
    } catch (e) {
      /* зіпсований — перечитаємо */
    }
  const cfg = { sched: getSchedule_(), remind: featureOn_('Нагадування 15 хв') };
  CacheService.getScriptCache().put('cfg', JSON.stringify(cfg), 21600);
  return cfg;
}

function isOpenAt_(d, sched) {
  sched = sched || getSchedule_();
  const p = kyivParts_(d),
    s = sched[p.dow];
  return !!s && p.min >= s.start && p.min < s.end;
}

/** Найближчий час відкриття «HH:mm» після d (якщо зараз відкрито — наступне відкриття). */
function nextOpen_(d, sched) {
  sched = sched || getSchedule_();
  const p = kyivParts_(d);
  for (let k = 0; k <= 7; k++) {
    const dow = ((p.dow - 1 + k) % 7) + 1,
      s = sched[dow];
    if (!s) continue;
    if (k === 0 && p.min >= s.start) continue;
    return minToHhmm_(s.start);
  }
  return null;
}

/** Робочі хвилини між двома моментами за графіком. */
function workingMinutesBetween_(a, b, sched) {
  sched = sched || getSchedule_();
  let t = a.getTime(),
    total = 0,
    guard = 0;
  const end = b.getTime();
  while (t < end && guard++ < 60) {
    const p = kyivParts_(new Date(t));
    const midnight = t - p.min * 60000 - p.sec * 1000 - (t % 1000);
    const s = sched[p.dow];
    if (s) {
      const from = Math.max(t, midnight + s.start * 60000),
        to = Math.min(end, midnight + s.end * 60000);
      if (to > from) total += (to - from) / 60000;
    }
    t = midnight + 86400000;
  }
  return Math.round(total);
}

// ---------- Заявки / Обладнання ----------

function setupLeads_(ss) {
  const sh = ensureSheet_(ss, SH.LEADS);
  ensureHeaders_(sh, LEAD_COLS, 1);
  applyTable_(sh, LEAD_COLS, 1);
  // «Час відповіді, хв» — одна формула в заголовку на весь стовпець (цілі стовпці не зсуваються від вставки рядків),
  // замість формули в кожному новому рядку.
  const P = colLetter_(LC.taken),
    B = colLetter_(LC.created),
    Q = LC.respMin;
  const qFormula = lf_(
    '=ARRAYFORMULA(IF(ROW(' +
      B +
      ':' +
      B +
      ')=1,"' +
      LEAD_COLS[Q - 1].h +
      '",IF(ISNUMBER(' +
      P +
      ':' +
      P +
      ')*ISNUMBER(' +
      B +
      ':' +
      B +
      '),ROUND((' +
      P +
      ':' +
      P +
      '-' +
      B +
      ':' +
      B +
      ')*1440),"")))',
  );
  // Під формулою стовпець має бути порожній (старі поклітинкові формули чи значення дають #REF! у Q1)
  sh.getRange(2, Q, sh.getMaxRows() - 1, 1).clearContent();
  if (sh.getRange(1, Q).getFormula() !== qFormula) sh.getRange(1, Q).setFormula(qFormula);
  const n = LEAD_COLS.length,
    rows = sh.getMaxRows() - 1;
  // Правила — від рядка 1 (заголовок під них не підпадає), щоб вставка нових заявок у рядок 2 їх розширювала.
  const L = function (k) {
    return '$' + colLetter_(LC[k]) + '1';
  };
  const range = sh.getRange(1, 1, rows + 1, n);
  const final = 'OR(' + L('status') + '="Оплачено",' + L('status') + '="Відмова",' + L('status') + '="Спам")';
  const cf = function (formula, setter) {
    return setter(
      SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(lf_(formula)).setRanges([range]),
    ).build();
  };
  const rules = [
    // Відмова без причини / Оплачено без ваги чи суми — підсвітити рядок.
    cf(
      '=OR(AND(' +
        L('status') +
        '="Відмова",' +
        L('reason') +
        '=""),AND(' +
        L('status') +
        '="Оплачено",OR(' +
        L('factWeight') +
        '="",' +
        L('amount') +
        '="")))',
      function (b) {
        return b.setBackground('#f4cccc');
      },
    ),
    // «Нова» старша за 15 хв у робочий час — червоний фон.
    cf(
      '=AND(' +
        L('status') +
        '="Нова",ISNUMBER(' +
        L('created') +
        '),NOW()-' +
        L('created') +
        '>15/1440,INDIRECT("WORK_OPEN_NOW")=TRUE)',
      function (b) {
        return b.setBackground('#e06666').setFontColor('#ffffff');
      },
    ),
    // Наступний контакт сьогодні — жовтий; прострочений — помаранчевий (для незакритих).
    cf(
      '=AND(ISNUMBER(' + L('nextContact') + '),INT(' + L('nextContact') + ')=TODAY(),NOT(' + final + '))',
      function (b) {
        return b.setBackground('#fff2cc');
      },
    ),
    cf(
      '=AND(ISNUMBER(' + L('nextContact') + '),INT(' + L('nextContact') + ')<TODAY(),NOT(' + final + '))',
      function (b) {
        return b.setBackground('#f9cb9c');
      },
    ),
    cf('=' + L('status') + '="Оплачено"', function (b) {
      return b.setFontColor('#38761d');
    }),
    cf('=OR(' + L('status') + '="Спам",' + L('status') + '="Відмова")', function (b) {
      return b.setFontColor('#999999');
    }),
  ];
  sh.setConditionalFormatRules(rules);
  sh.setTabColor('#e69138');
}

function setupEquip_(ss) {
  const sh = ensureSheet_(ss, SH.EQUIP);
  ensureHeaders_(sh, EQ_COLS, 1);
  applyTable_(sh, EQ_COLS, 1, { minRows: 500 });
  const range = sh.getRange(1, 1, sh.getMaxRows(), EQ_COLS.length);
  const S = '$' + colLetter_(EC.status) + '1',
    R = '$' + colLetter_(EC.reason) + '1';
  sh.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(lf_('=AND(' + S + '="Відмова",' + R + '="")'))
      .setBackground('#f4cccc')
      .setRanges([range])
      .build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(
        lf_('=AND(' + S + '="Нова",ISNUMBER($B1),NOW()-$B1>15/1440,INDIRECT("WORK_OPEN_NOW")=TRUE)'),
      )
      .setBackground('#e06666')
      .setFontColor('#ffffff')
      .setRanges([range])
      .build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(lf_('=' + S + '="Продано"'))
      .setFontColor('#38761d')
      .setRanges([range])
      .build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(lf_('=' + S + '="Відмова"'))
      .setFontColor('#999999')
      .setRanges([range])
      .build(),
  ]);
  sh.setTabColor('#e69138');
}

// ---------- Прайс ----------

function setupPrices_(ss) {
  const sh = ensureSheet_(ss, SH.PRICES);
  const n = PRICE_COLS.length;
  ensureHeaders_(sh, PRICE_COLS, PRICE_HEADER_ROW);
  applyTable_(sh, PRICE_COLS, PRICE_HEADER_ROW, { minRows: 300, hints: priceHints_() });
  const title = sh.getRange(1, 1, 1, 6);
  // Без об'єднання: об'єднана A1:F1 не дає закріпити колонку «Ціна» (setFrozenColumns). Текст і так видно.
  title.breakApart();
  if (!String(sh.getRange('A1').getValue()).trim()) sh.getRange('A1').setValue('Ціни оновлено: —');
  title
    .setFontFamily(THEME.font)
    .setFontWeight('bold')
    .setFontSize(12)
    .setFontColor('#274e13')
    .setBackground('#e6f4ea')
    .setVerticalAlignment('middle');
  // Колонка A закріплена (ціну видно при прокрутці на телефоні), а закріплена колонка обрізає текст, що виходить за неї.
  // Тому «Ціни оновлено: дата» переноситься в два рядки в межах A.
  sh.getRange('A1').setWrap(true).setFontSize(10);
  sh.setRowHeight(1, 46);
  protectWarn_(sh.getRange('A1:F1'), '«Ціни оновлено» ставить скрипт');

  const first = PRICE_HEADER_ROW + 1,
    rows = sh.getMaxRows() - PRICE_HEADER_ROW;
  sh.getRange(first, 1, rows, n).setFontSize(12);
  sh.setRowHeightsForced(first, rows, 34);
  sh.getRange(first, PC.price, rows, 3).setFontWeight('bold').setHorizontalAlignment('center');
  sh.setFrozenColumns(1);

  const range = sh.getRange(first, 1, rows, n);
  const A = '$A' + first,
    B = '$B' + first,
    C = '$C' + first,
    D = '$D' + first,
    E = '$E' + first,
    F = '$F' + first,
    H = '$H' + first;
  sh.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(
        lf_(
          '=AND(' +
            D +
            '<>"",OR(AND(ISNUMBER(' +
            B +
            '),ISNUMBER(' +
            C +
            '),' +
            B +
            '>' +
            C +
            '),' +
            E +
            '="",NOT(OR(ISNUMBER(' +
            A +
            '),ISNUMBER(' +
            B +
            '),ISNUMBER(' +
            C +
            '),' +
            H +
            '<>""))))',
        ),
      )
      .setBackground('#f4cccc')
      .setRanges([range])
      .build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied(lf_('=AND(' + D + '<>"",' + F + '<>TRUE)'))
      .setFontColor('#999999')
      .setRanges([range])
      .build(),
  ]);
  sh.setTabColor('#6aa84f');
}

function setupPriceHistory_(ss) {
  const sh = ensureSheet_(ss, SH.PRICE_HISTORY);
  ensureHeaders_(sh, HISTORY_COLS, 1);
  applyTable_(sh, HISTORY_COLS, 1, { minRows: 200 });
  protectWarn_(sh.getRange(2, 1, sh.getMaxRows() - 1, HISTORY_COLS.length), 'історію пише скрипт');
  sh.setTabColor('#6aa84f');
}

// ---------- Папки на Drive ----------

function ensureFolders_() {
  const ensure = function (label, name) {
    const id = String(getSetting_(label, '') || '');
    if (id) {
      try {
        DriveApp.getFolderById(id).getName();
        return id;
      } catch (e) {
        log_('WARN', 'setup: папка', label + ': ' + id + ' недоступна, створюю нову');
      }
    }
    const f = DriveApp.createFolder(name);
    setSetting_(label, f.getId());
    return f.getId();
  };
  const test = isTestEnv_() ? ' (TEST)' : '';
  ensure('ID папки фото', 'Ресурс Кабель — Заявки (фото)' + test);
  ensure('ID папки резервних копій', 'Ресурс Кабель — Резервні копії' + test);
}

// ---------- Збережені фільтри (filter views) — через розширений сервіс Sheets ----------

function setupFilterViews_(ss) {
  const sh = sheet_(SH.LEADS);
  const sheetId = sh.getSheetId();
  const meta = Sheets.Spreadsheets.get(ss.getId(), {
    fields: 'sheets(properties(sheetId),filterViews(title))',
  });
  const existing = [];
  (meta.sheets || []).forEach(function (s) {
    if (s.properties.sheetId === sheetId)
      (s.filterViews || []).forEach(function (v) {
        existing.push(v.title);
      });
  });
  const N = '$' + colLetter_(LC.status) + '2',
    O = '$' + colLetter_(LC.manager) + '2';
  const V = '$' + colLetter_(LC.nextContact) + '2',
    Z = '$' + colLetter_(LC.paidAt) + '2';
  const active =
    'OR(' +
    LEAD_ACTIVE.map(function (s) {
      return N + '="' + s.replace(/"/g, '""') + '"';
    }).join(',') +
    ')';
  const views = [
    { title: 'Нові', f: '=' + N + '="Нова"', sortCol: LC.created, desc: true },
    { title: 'Нові зверху (усі заявки)', f: '=' + '$A2<>""', sortCol: LC.created, desc: true },
    {
      title: 'На сьогодні',
      f: '=AND(ISNUMBER(' + V + '),INT(' + V + ')<=TODAY(),' + active + ')',
      sortCol: LC.nextContact,
    },
    {
      title: 'Оплачено за місяць',
      f: '=AND(' + N + '="Оплачено",ISNUMBER(' + Z + '),EOMONTH(' + Z + ',0)=EOMONTH(TODAY(),0))',
    },
    { title: 'Активні (усі)', f: '=' + active },
  ];
  getManagers_().forEach(function (m) {
    views.push({
      title: 'Мої активні — ' + m.name,
      f: '=AND(' + O + '="' + m.name.replace(/"/g, '""') + '",' + active + ')',
    });
  });
  const requests = views
    .filter(function (v) {
      return existing.indexOf(v.title) < 0;
    })
    .map(function (v) {
      const fv = {
        title: v.title,
        range: { sheetId: sheetId, startRowIndex: 0, startColumnIndex: 0, endColumnIndex: LEAD_COLS.length },
        filterSpecs: [
          {
            columnIndex: 0,
            filterCriteria: {
              condition: { type: 'CUSTOM_FORMULA', values: [{ userEnteredValue: lf_(v.f) }] },
            },
          },
        ],
      };
      if (v.sortCol)
        fv.sortSpecs = [{ dimensionIndex: v.sortCol - 1, sortOrder: v.desc ? 'DESCENDING' : 'ASCENDING' }];
      return { addFilterView: { filter: fv } };
    });
  if (requests.length) Sheets.Spreadsheets.batchUpdate({ requests: requests }, ss.getId());
}

// ---------- Порядок аркушів ----------

function removeEmptyDefaultSheet_(ss) {
  ['Аркуш1', 'Sheet1', 'Лист1'].forEach(function (n) {
    const sh = ss.getSheetByName(n);
    if (sh && sh.getLastRow() === 0 && sh.getLastColumn() === 0 && ss.getSheets().length > 1)
      ss.deleteSheet(sh);
  });
}

function orderSheets_(ss) {
  [SH.HELP, SH.LEADS, SH.EQUIP, SH.PRICES, SH.DASH, SH.PRICE_HISTORY, SH.DICT, SH.SETTINGS, SH.LOG].forEach(
    function (name, i) {
      const sh = ss.getSheetByName(name);
      if (sh) {
        ss.setActiveSheet(sh);
        ss.moveActiveSheet(i + 1);
      }
    },
  );
  ss.setActiveSheet(ss.getSheetByName(SH.LEADS));
}

// ---------- Тригери ----------

const TRIGGER_HANDLERS = [
  'onEditInstalled',
  'tick',
  'pollTelegram',
  'morningSummary',
  'weeklyBackup',
  'dailyMaintenance',
  'minuteTick',
  'syncInbox', // старі тригери — видаляються
];
const MINUTE_LEGACY = ['pollTelegram', 'syncInbox', 'tick']; // усе це тепер робить minuteTick

/**
 * Ставить minuteTick раз на every (1 або 10) хв і прибирає решту регулярних тригерів, зокрема старі.
 * Спершу створюємо новий, потім видаляємо старі: якщо Google відмовить посередині, без тригера не лишимось.
 */
function setMinuteTrigger_(every) {
  const old = ScriptApp.getProjectTriggers().filter(function (t) {
    const h = t.getHandlerFunction();
    return h === 'minuteTick' || MINUTE_LEGACY.indexOf(h) >= 0;
  });
  ScriptApp.newTrigger('minuteTick').timeBased().everyMinutes(every).create();
  old.forEach(function (t) {
    ScriptApp.deleteTrigger(t);
  });
  setProp_('TICK_MODE', every); // останнім: не дійшли сюди — наступний запуск усе повторить
}

/**
 * З minuteTick: щохвилини в робочий час, раз на 10 хв поза ним. Щоденні тригери «на відкриття/закриття» не потрібні:
 * Google запускає їх із похибкою до 15 хв, а тут — точно за графіком, з вихідними і зі змінами в «Налаштуваннях».
 * Повертає, як часто тригер працює насправді.
 */
function switchMinuteTrigger_(fast, props) {
  const want = fast ? 1 : 10;
  const mode = Number((props || {}).TICK_MODE || 0);
  if (mode === want) return want;
  const cache = CacheService.getScriptCache();
  try {
    const res = withLock_(
      function () {
        if (Number(prop_('TICK_MODE', '0')) !== want) setMinuteTrigger_(want);
        return want;
      },
      { timeout: 1000, flush: true, skipIfBusy: true },
    );
    if (res !== LOCK_BUSY) return want;
  } catch (e) {
    if (!cache.get('trigger_err')) {
      cache.put('trigger_err', '1', 3600);
      log_(
        'ERROR',
        'Тригер minuteTick',
        'не вдалося перемкнути на ' + want + ' хв: ' + ((e && e.message) || e),
      );
    }
  }
  return mode || 1;
}

/** Рівно один minuteTick і жодного старого тригера; якщо не так — ставить заново. Із setup() і щоденно. */
function ensureMinuteTrigger_() {
  let n = 0,
    legacy = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    const h = t.getHandlerFunction();
    if (h === 'minuteTick') n++;
    else if (MINUTE_LEGACY.indexOf(h) >= 0) legacy++;
  });
  if (n === 1 && !legacy && prop_('TICK_MODE')) return false;
  setMinuteTrigger_(minuteFast_(new Date(), getSchedule_()) ? 1 : 10);
  return true;
}

function installTriggers() {
  const ss = ss_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (TRIGGER_HANDLERS.indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('onEditInstalled').forSpreadsheet(ss).onEdit().create();
  CacheService.getScriptCache().remove('cfg');
  setMinuteTrigger_(minuteFast_(new Date(), getSchedule_()) ? 1 : 10);
  ScriptApp.newTrigger('morningSummary')
    .timeBased()
    .atHour(8)
    .nearMinute(0)
    .everyDays(1)
    .inTimezone(TZ)
    .create();
  ScriptApp.newTrigger('weeklyBackup')
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.SUNDAY)
    .atHour(3)
    .inTimezone(TZ)
    .create();
  ScriptApp.newTrigger('dailyMaintenance').timeBased().atHour(4).everyDays(1).inTimezone(TZ).create();
  const msg =
    'Тригери встановлено' +
    ' (minuteTick: щохвилини в робочий час, раз на 10 хв поза ним; «Вхідні», нагадування, прайс' +
    (tgButtonsOn_() ? ' + кнопки Telegram)' : '; кнопки Telegram вимкнено: TG_BUTTONS≠true)');
  log_('INFO', 'installTriggers', msg);
  toast_(msg);
}

/** Вручну з редактора: роботи minuteTick, разом із щогодинними. Окремого тригера більше немає. */
function tick() {
  const t0 = Date.now();
  const ms = {};
  tickJobs_(stepper_('tick', ms), null, new Date(), { heavy: true });
  tickReport_('tick', t0, ms, '');
}

/** Щодня о 04:00: чистка журналу і службового стану. */
function dailyMaintenance() {
  try {
    if (ensureMinuteTrigger_())
      log_('WARN', 'Тригер minuteTick', 'бракувало або був зайвий — поставлено заново');
  } catch (e) {
    log_('ERROR', 'Тригер minuteTick', String(e));
  }
  const n = cleanupLog_();
  try {
    const k = cleanupInbox_();
    if (k)
      log_('INFO', 'Вхідні', 'Видалено перенесених рядків старших за ' + INBOX_KEEP_DAYS + ' днів: ' + k);
  } catch (e) {
    log_('ERROR', 'Вхідні: чистка', String(e));
  }
  const reminded = jsonProp_('TG_REMINDED', []);
  if (reminded.length > 300) setJsonProp_('TG_REMINDED', reminded.slice(-300));
  if (n) log_('INFO', 'Журнал', 'Видалено записів старших за 90 днів: ' + n);
}

// ---------- Перевірка конфігурації ----------

function checkConfig() {
  const lines = [],
    ok = function (s) {
      lines.push('✅ ' + s);
    },
    warn = function (s) {
      lines.push('⚠️ ' + s);
    },
    bad = function (s) {
      lines.push('❌ ' + s);
    };
  const p = props_().getProperties();
  const env = p.ENV || 'prod';
  env === 'prod' || env === 'test'
    ? ok('ENV = ' + env)
    : bad('ENV має бути prod або test (зараз «' + env + '»)');
  ['TG_TOKEN', 'TG_CHAT_ID', 'FORM_KEY'].forEach(function (k) {
    p[k] ? ok(k + ' заповнено') : bad(k + ' не заповнено');
  });
  if (p.FORM_KEY && p.FORM_KEY.length < 16) warn('FORM_KEY короткий — краще 24+ випадкових символи');
  p.VERCEL_DEPLOY_HOOK
    ? /^https:\/\/api\.vercel\.com\//.test(p.VERCEL_DEPLOY_HOOK)
      ? ok('VERCEL_DEPLOY_HOOK заповнено')
      : warn('VERCEL_DEPLOY_HOOK не схожий на https://api.vercel.com/…')
    : warn('VERCEL_DEPLOY_HOOK порожній — сайт не перезбиратиметься після зміни цін');
  p.TURNSTILE_SECRET
    ? ok('TURNSTILE_SECRET заповнено (перевірка Turnstile увімкнена)')
    : ok('TURNSTILE_SECRET порожній (Turnstile вимкнено — це нормально)');
  const btn = String(p.TG_BUTTONS || 'false').toLowerCase();
  btn === 'true' || btn === 'false' ? ok('TG_BUTTONS = ' + btn) : bad('TG_BUTTONS має бути true або false');

  if (p.TG_TOKEN && env !== 'test') {
    try {
      const me = tgApi_('getMe', {});
      ok('Бот: @' + me.result.username);
      const wh = tgApi_('getWebhookInfo', {});
      if (wh.result.url)
        (btn === 'true' ? bad : warn)(
          'На боті встановлено вебхук (' +
            wh.result.url +
            '). Для кнопок потрібно deleteWebhook — інакше getUpdates не працює.',
        );
      else ok('Вебхука немає — getUpdates працюватиме');
      if (p.TG_CHAT_ID) {
        const ch = tgApi_('getChat', { chat_id: p.TG_CHAT_ID });
        ok('Чат: ' + (ch.result.title || ch.result.id));
      }
    } catch (e) {
      bad('Telegram: ' + e.message);
    }
  }

  try {
    const groups = getGroups_();
    groups.length ? ok('Груп у «Довідниках»: ' + groups.length) : bad('Немає груп у «Довідниках»');
    const mans = getManagers_();
    if (!mans.length) warn("Менеджери в «Довідниках» не заповнені (ім'я, email, Telegram user id)");
    else {
      ok('Менеджерів: ' + mans.length);
      mans.forEach(function (m) {
        if (!m.tgId && btn === 'true')
          warn('У менеджера «' + m.name + "» немає Telegram user id — «Беру» підпише його ім'ям з Telegram");
      });
    }
    const sched = getSchedule_();
    const days = sched.filter(function (x) {
      return x;
    }).length;
    days
      ? ok(
          'Робочих днів у графіку: ' +
            days +
            ' (зараз ' +
            (isOpenAt_(new Date(), sched) ? 'відкрито' : 'зачинено') +
            ')',
        )
      : bad('Графік роботи порожній');
    ['ID папки фото', 'ID папки резервних копій'].forEach(function (label) {
      const id = getSetting_(label, '');
      if (!id) return bad(label + ': порожньо — запустіть setup()');
      try {
        const f = DriveApp.getFolderById(id);
        f.getSharingAccess() === DriveApp.Access.PRIVATE
          ? ok(label + ': «' + f.getName() + '», доступ приватний')
          : bad(label + ': папка має публічний/посилальний доступ!');
      } catch (e) {
        bad(label + ': папка недоступна');
      }
    });
  } catch (e) {
    bad('Таблиця: ' + e.message + ' (запустіть setup())');
  }

  const handlers = ScriptApp.getProjectTriggers().map(function (t) {
    return t.getHandlerFunction();
  });
  ['onEditInstalled', 'minuteTick', 'morningSummary', 'weeklyBackup', 'dailyMaintenance'].forEach(
    function (h) {
      handlers.indexOf(h) >= 0
        ? ok('Тригер ' + h)
        : warn('Немає тригера ' + h + ' — запустіть installTriggers()');
    },
  );
  MINUTE_LEGACY.forEach(function (h) {
    if (handlers.indexOf(h) >= 0)
      warn('Старий тригер ' + h + ' (його замінив minuteTick) — запустіть installTriggers()');
  });
  if (btn !== 'true') ok('Кнопки Telegram вимкнено (TG_BUTTONS≠true): minuteTick лише переносить «Вхідні»');

  // Адреса /exec записується сама при першому запиті до web app (у редакторі getUrl() дає /dev).
  const url = p.WEB_APP_URL || '';
  url
    ? ok('Web app: ' + url)
    : warn(
        "Адреса web app ще невідома: розгорніть web app і відкрийте <URL>/exec?action=status — скрипт запам'ятає її",
      );

  try {
    const owner = DriveApp.getFileById(ss_().getId());
    owner.getSharingAccess() === DriveApp.Access.PRIVATE
      ? ok('Таблиця не публічна')
      : bad('Таблиця доступна за посиланням — вимкніть загальний доступ!');
    const editors = owner.getEditors().map(function (u) {
      return u.getEmail();
    });
    ok('Редактори: ' + editors.join(', '));
  } catch (e) {
    warn('Не вдалося перевірити доступ до таблиці: ' + e.message);
  }

  const report = 'checkConfig()\n\n' + lines.join('\n');
  const level = lines.some(function (l) {
    return l.indexOf('❌') === 0;
  })
    ? 'ERROR'
    : lines.some(function (l) {
          return l.indexOf('⚠️') === 0;
        })
      ? 'WARN'
      : 'INFO';
  log_(level, 'checkConfig', lines.join(' | '));
  alert_(report);
  return report;
}
