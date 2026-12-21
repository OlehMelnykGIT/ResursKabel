/**
 * dashboard.gs — аркуш «Дашборд»: лише формули й графіки, без ручних даних.
 * Перебудовується повністю при кожному setup() (вибраний місяць/тиждень зберігається).
 *
 * Посилання на «Заявки» — цілими колонками (Заявки!B:B): нові рядки вставляються в рядок 2,
 * і діапазони на кшталт B2:B зсувалися б.
 */

function setupDashboard_(ss) {
  const sh = ensureSheet_(ss, SH.DASH);
  const keepMonth = String(sh.getRange('B2').getDisplayValue() || '');
  const keepWeek = String(sh.getRange('B3').getDisplayValue() || '');
  sh.getCharts().forEach(function (c) {
    sh.removeChart(c);
  });
  clearOwnProtections_(sh);
  sh.clear();
  sh.clearConditionalFormatRules();
  sh.getDataRange().clearDataValidations();
  ensureMinRows_(sh, 90);
  ensureMinCols_(sh, 30);

  const Q = function (k) {
    return "'Заявки'!$" + colLetter_(LC[k]) + ':$' + colLetter_(LC[k]);
  };
  const EQB = "'Обладнання'!$B:$B";
  const B = Q('created'),
    N = Q('status'),
    Z = Q('paidAt');

  // ---- Допоміжні (приховані) колонки X:Z ----
  sh.getRange('X1:Z1').setValues([['Місяці', 'Тижні', 'Межі']]);
  const months = [],
    weeks = [];
  for (let i = 0; i < 12; i++) {
    months.push(['=TEXT(EDATE(DATE(YEAR(TODAY()),MONTH(TODAY()),1),-' + i + '),"yyyy-mm")']);
    weeks.push(['=TEXT(TODAY()-WEEKDAY(TODAY(),3)-' + 7 * i + ',"yyyy-mm-dd")']);
  }
  sh.getRange('X2:X13').setFormulas(lfAll_(months));
  sh.getRange('Y2:Y13').setFormulas(lfAll_(weeks));
  sh.getRange('Z2:Z5').setFormulas(
    lfAll_([
      ['=DATE(VALUE(LEFT($B$2,4)),VALUE(RIGHT($B$2,2)),1)'],
      ['=EDATE($Z$2,1)'],
      ['=DATE(VALUE(LEFT($B$3,4)),VALUE(MID($B$3,6,2)),VALUE(RIGHT($B$3,2)))'],
      ['=$Z$4+7'],
    ]),
  );

  // ---- Вибір періоду ----
  sh.getRange('A1').setValue('Дашборд «Ресурс Кабель»').setFontSize(16).setFontWeight('bold');
  sh.getRange('A2:A3')
    .setValues([['Місяць'], ['Тиждень (з понеділка)']])
    .setFontWeight('bold');
  const cur = fmtDate_(new Date(), 'yyyy-MM');
  const p = kyivParts_(new Date());
  const monday = fmtDate_(new Date(Date.now() - (p.dow - 1) * 86400000), 'yyyy-MM-dd');
  sh.getRange('B2:B3')
    .setNumberFormat('@')
    .setValues([
      [/^\d{4}-\d{2}$/.test(keepMonth) ? keepMonth : cur],
      [/^\d{4}-\d{2}-\d{2}$/.test(keepWeek) ? keepWeek : monday],
    ]);
  sh.getRange('B2').setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInRange(sh.getRange('X2:X13'), true).build(),
  );
  sh.getRange('B3').setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInRange(sh.getRange('Y2:Y13'), true).build(),
  );
  sh.getRange('B2:B3').setBackground('#fff2cc').setFontWeight('bold');
  sh.getRange('C2').setValue('← оберіть зі списку').setFontColor('#999999');

  // ---- Показники: колонка B — місяць, C — тиждень ----
  const P = { B: ['$Z$2', '$Z$3'], C: ['$Z$4', '$Z$5'] };
  const inP = function (col, range) {
    return range + ',">="&' + P[col][0] + ',' + range + ',"<"&' + P[col][1];
  };
  const cnt = function (col, extra) {
    return 'COUNTIFS(' + inP(col, B) + (extra || '') + ')';
  };
  const st = function (s) {
    return ',' + N + ',"' + s.replace(/"/g, '""') + '"';
  };
  // «Спам» (і тестові заявки smoke, що пишуться зі статусом «Спам») у статистику не потрапляє.
  const noSpam = ',' + N + ',"<>Спам"';
  const stages = ["Зв'язались", 'Оцінено', 'Узгоджено', 'Оплачено'];
  const fromStage = function (col, i) {
    return stages
      .slice(i)
      .map(function (s) {
        return cnt(col, st(s));
      })
      .join('+');
  };

  const rows = [
    [
      'Звернення (метал, без спаму)',
      function (c) {
        return '=' + cnt(c, noSpam);
      },
      '0',
    ],
    [
      '  спам і тестові (не враховано)',
      function (c) {
        return '=' + cnt(c, st('Спам'));
      },
      '0',
    ],
    [
      '  фізособи',
      function (c) {
        return '=' + cnt(c, ',' + Q('type') + ',"Фізособа"' + noSpam);
      },
      '0',
    ],
    [
      '  компанії',
      function (c) {
        return '=' + cnt(c, ',' + Q('type') + ',"Компанія"' + noSpam);
      },
      '0',
    ],
    [
      'Звернення (обладнання)',
      function (c) {
        return '=COUNTIFS(' + inP(c, EQB) + ')';
      },
      '0',
    ],
    ['ВОРОНКА (досягли етапу; без спаму)', null],
    [
      'Нова',
      function (c) {
        return '=' + cnt(c) + '-' + cnt(c, st('Спам'));
      },
      '0',
    ],
    [
      "Зв'язались і далі",
      function (c) {
        return '=' + fromStage(c, 0);
      },
      '0',
    ],
    [
      'Оцінено і далі (кваліфіковані)',
      function (c) {
        return '=' + fromStage(c, 1);
      },
      '0',
    ],
    [
      'Узгоджено і далі',
      function (c) {
        return '=' + fromStage(c, 2);
      },
      '0',
    ],
    [
      'Оплачено',
      function (c) {
        return '=' + fromStage(c, 3);
      },
      '0',
    ],
    [
      'Частка кваліфікованих',
      function (c) {
        return '=IFERROR(' + c + '14/' + c + '12,0)';
      },
      '0%',
    ],
    [
      'Частка угод',
      function (c) {
        return '=IFERROR(' + c + '16/' + c + '12,0)';
      },
      '0%',
    ],
    ['ШВИДКІСТЬ (хв від заявки до «Взято в роботу»)', null],
    [
      'Середній час першої відповіді, хв',
      function (c) {
        return (
          '=IFERROR(ROUND(AVERAGEIFS(' + Q('respMin') + ',' + inP(c, B) + ',' + Q('respMin') + ',">=0")),"—")'
        );
      },
      '0',
    ],
    [
      'Медіанний час, хв',
      function (c) {
        return (
          '=IFERROR(MEDIAN(FILTER(' +
          Q('respMin') +
          ',' +
          B +
          '>=' +
          P[c][0] +
          ',' +
          B +
          '<' +
          P[c][1] +
          ',ISNUMBER(' +
          Q('respMin') +
          '))),"—")'
        );
      },
      '0',
    ],
    [
      'Частка відповідей до 15 хв',
      function (c) {
        return (
          '=IFERROR(COUNTIFS(' +
          inP(c, B) +
          ',' +
          Q('respMin') +
          ',"<=15",' +
          Q('respMin') +
          ',">=0")/COUNTIFS(' +
          inP(c, B) +
          ',' +
          Q('respMin') +
          ',">=0"),"—")'
        );
      },
      '0%',
    ],
    ['ГРОШІ (за датою оплати)', null],
    [
      'Угод (оплачено)',
      function (c) {
        return '=COUNTIFS(' + inP(c, Z) + st('Оплачено') + ')';
      },
      '0',
    ],
    [
      'Тонн (фактична вага)',
      function (c) {
        return '=SUMIFS(' + Q('factWeight') + ',' + inP(c, Z) + st('Оплачено') + ')/1000';
      },
      '#,##0.00 "т"',
    ],
    [
      'Сума угод',
      function (c) {
        return '=SUMIFS(' + Q('amount') + ',' + inP(c, Z) + st('Оплачено') + ')';
      },
      FMT.MONEY,
    ],
    [
      'Середня угода',
      function (c) {
        return '=IFERROR(' + c + '26/' + c + '24,0)';
      },
      FMT.MONEY,
    ],
  ];
  sh.getRange('A5:C5')
    .setValues([['Показник', 'Місяць', 'Тиждень']])
    .setFontWeight('bold')
    .setBackground('#1f4e78')
    .setFontColor('#ffffff');
  rows.forEach(function (r, i) {
    const row = 6 + i;
    sh.getRange(row, 1).setValue(r[0]);
    if (!r[1]) {
      sh.getRange(row, 1, 1, 3).setFontWeight('bold').setBackground('#d9e2f3');
      return;
    }
    sh.getRange(row, 2).setFormula(lf_(r[1]('B')));
    sh.getRange(row, 3).setFormula(lf_(r[1]('C')));
    sh.getRange(row, 2, 1, 2).setNumberFormat(r[2]);
  });
  // Перевірка, що посилання на рядки в формулах частки збігаються (12 = «Нова», 14 = «Оцінено і далі», 16 = «Оплачено», 24/26 = угоди/сума).

  // ---- Розбивки за місяць (QUERY) ----
  const dt = function (cell) {
    return '"&TEXT(' + cell + ',"yyyy-mm-dd")&" 00:00:00';
  };
  const per = function (letter) {
    return letter + " >= datetime '" + dt('$Z$2') + "' and " + letter + " < datetime '" + dt('$Z$3') + "'";
  };
  const L = function (k) {
    return colLetter_(LC[k]);
  };
  const query = function (sel, where, group, order, labels) {
    return (
      "=IFERROR(QUERY('Заявки'!A:" +
      L('paidAt') +
      ',"select ' +
      sel +
      ' where ' +
      where +
      ' group by ' +
      group +
      ' order by ' +
      order +
      ' label ' +
      labels +
      '",1),"немає даних")'
    );
  };
  const blocks = [
    [
      'E5',
      'За джерелами (місяць)',
      query(
        L('source') + ', count(A)',
        per(L('created')) + ' and A is not null and ' + L('status') + " <> 'Спам'",
        L('source'),
        'count(A) desc',
        L('source') + " 'Джерело', count(A) 'Звернень'",
      ),
    ],
    [
      'H5',
      'За групами (місяць)',
      query(
        L('group') + ', count(A)',
        per(L('created')) + ' and A is not null and ' + L('status') + " <> 'Спам'",
        L('group'),
        'count(A) desc',
        L('group') + " 'Що здає', count(A) 'Звернень'",
      ),
    ],
    [
      'E21',
      'Причини відмов (місяць, топ)',
      query(
        L('reason') + ', count(A)',
        per(L('created')) + ' and ' + L('status') + " = 'Відмова'",
        L('reason'),
        'count(A) desc',
        L('reason') + " 'Причина', count(A) 'Кількість'",
      ),
    ],
    [
      'H21',
      'UTM-джерела угод (місяць, за датою оплати)',
      query(
        L('utm') + ', count(A), sum(' + L('amount') + '), sum(' + L('factWeight') + ')',
        per(L('paidAt')) + ' and ' + L('status') + " = 'Оплачено'",
        L('utm'),
        'sum(' + L('amount') + ') desc',
        L('utm') +
          " 'UTM', count(A) 'Угод', sum(" +
          L('amount') +
          ") 'Сума, ₴', sum(" +
          L('factWeight') +
          ") 'Кг'",
      ),
    ],
  ];
  blocks.forEach(function (b) {
    const a = sh.getRange(b[0]);
    a.setValue(b[1]).setFontWeight('bold');
    a.offset(1, 0).setFormula(lf_(b[2]));
  });

  // ---- Таблиці для графіків ----
  // 1) Звернення по тижнях за джерелами (12 тижнів)
  const T1 = 40;
  sh.getRange(T1 - 1, 1)
    .setValue('Звернення по тижнях за джерелами (12 тижнів)')
    .setFontWeight('bold');
  const sources = SOURCES.slice();
  sh.getRange(T1, 1, 1, sources.length + 1)
    .setValues([['Тиждень з'].concat(sources)])
    .setFontWeight('bold');
  const t1 = [];
  for (let i = 0; i < 12; i++) {
    const r = T1 + 1 + i;
    const row = ['=TODAY()-WEEKDAY(TODAY(),3)-' + 7 * (11 - i)];
    sources.forEach(function (s, j) {
      const colL = colLetter_(j + 2);
      row.push(
        '=COUNTIFS(' +
          B +
          ',">="&$A' +
          r +
          ',' +
          B +
          ',"<"&($A' +
          r +
          '+7),' +
          Q('source') +
          ',' +
          colL +
          '$' +
          T1 +
          noSpam +
          ')',
      );
    });
    t1.push(row);
  }
  sh.getRange(T1 + 1, 1, 12, sources.length + 1).setFormulas(lfAll_(t1));
  sh.getRange(T1 + 1, 1, 12, 1).setNumberFormat('dd.mm');

  // 2) Воронка (місяць)
  const T2 = 56;
  sh.getRange(T2 - 1, 1)
    .setValue('Воронка (вибраний місяць)')
    .setFontWeight('bold');
  sh.getRange(T2, 1, 6, 2).setValues([
    ['Етап', 'Заявок'],
    ['Нова', '=B12'],
    ["Зв'язались", '=B13'],
    ['Оцінено', '=B14'],
    ['Узгоджено', '=B15'],
    ['Оплачено', '=B16'],
  ]);

  // 3) Тонни по місяцях (12 місяців)
  const T3 = 65;
  sh.getRange(T3 - 1, 1)
    .setValue('Тонни по місяцях (за датою оплати)')
    .setFontWeight('bold');
  sh.getRange(T3, 1, 1, 2)
    .setValues([['Місяць', 'Тонн']])
    .setFontWeight('bold');
  const t3 = [];
  for (let i = 0; i < 12; i++) {
    const r = T3 + 1 + i;
    t3.push([
      '=EDATE(DATE(YEAR(TODAY()),MONTH(TODAY()),1),-' + (11 - i) + ')',
      '=SUMIFS(' +
        Q('factWeight') +
        ',' +
        Z +
        ',">="&$A' +
        r +
        ',' +
        Z +
        ',"<"&EDATE($A' +
        r +
        ',1),' +
        N +
        ',"Оплачено")/1000',
    ]);
  }
  sh.getRange(T3 + 1, 1, 12, 2).setFormulas(lfAll_(t3));
  sh.getRange(T3 + 1, 1, 12, 1).setNumberFormat('mm.yyyy');
  sh.getRange(T3 + 1, 2, 12, 1).setNumberFormat('0.00');

  // ---- Графіки ----
  sh.insertChart(
    sh
      .newChart()
      .setChartType(Charts.ChartType.COLUMN)
      .addRange(sh.getRange(T1, 1, 13, sources.length + 1))
      .setNumHeaders(1)
      .setOption('isStacked', true)
      .setOption('title', 'Звернення по тижнях за джерелами')
      .setOption('legend', { position: 'right' })
      .setOption('width', 720)
      .setOption('height', 340)
      .setPosition(5, 13, 0, 0)
      .build(),
  );
  sh.insertChart(
    sh
      .newChart()
      .setChartType(Charts.ChartType.BAR)
      .addRange(sh.getRange(T2, 1, 6, 2))
      .setNumHeaders(1)
      .setOption('title', 'Воронка (місяць)')
      .setOption('legend', { position: 'none' })
      .setOption('width', 720)
      .setOption('height', 300)
      .setPosition(24, 13, 0, 0)
      .build(),
  );
  sh.insertChart(
    sh
      .newChart()
      .setChartType(Charts.ChartType.COLUMN)
      .addRange(sh.getRange(T3, 1, 13, 2))
      .setNumHeaders(1)
      .setOption('title', 'Тонни по місяцях')
      .setOption('legend', { position: 'none' })
      .setOption('width', 720)
      .setOption('height', 300)
      .setPosition(40, 13, 0, 0)
      .build(),
  );

  // ---- Оформлення ----
  sh.setColumnWidth(1, 330);
  sh.setColumnWidths(2, 2, 110);
  sh.setColumnWidth(4, 20);
  sh.setColumnWidths(5, 2, 170);
  sh.setColumnWidth(7, 20);
  sh.setColumnWidths(8, 4, 140);
  sh.hideColumns(24, 3);
  sh.setFrozenRows(3);
  // Захист: усе, крім вибору періоду, — лише попередження.
  const prot = sh
    .protect()
    .setDescription(PROT_PREFIX + ' дашборд — лише формули')
    .setWarningOnly(true);
  prot.setUnprotectedRanges([sh.getRange('B2:B3')]);
  sh.setTabColor('#3c78d8');
}
