/**
 * Мінімальні моки Google Apps Script для тестів apps-script/*.gs у Node.
 * Зберігаються лише значення, формули й примітки клітинок; усе оформлення (формати, кольори, захист,
 * умовне форматування, графіки) приймається «порожніми» викликами через універсальний проксі.
 */
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const DIR = new URL('../../apps-script/', import.meta.url);
export const GS_FILES = [
  'util.gs',
  'setup.gs',
  'prices.gs',
  'leads.gs',
  'telegram.gs',
  'api.gs',
  'dashboard.gs',
  'help.gs',
  'inbox.gs',
  'tests.gs',
];

/** Проксі, що приймає будь-який ланцюжок викликів: x.a().b.c() … */
export function any(name = 'any') {
  const fn = function () {};
  const p = new Proxy(fn, {
    get(_t, k) {
      if (k === 'then') return undefined;
      if (k === Symbol.toPrimitive) return () => '';
      if (k === 'toString') return () => `[${name}]`;
      return any(`${name}.${String(k)}`);
    },
    apply() {
      return p;
    },
  });
  return p;
}

function a1(ref) {
  const m = String(ref).match(/^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/);
  if (!m) throw new Error('a1: ' + ref);
  const col = (s) => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
  const r1 = Number(m[2]),
    c1 = col(m[1]);
  const r2 = m[4] ? Number(m[4]) : r1,
    c2 = m[3] ? col(m[3]) : c1;
  return [r1, c1, r2 - r1 + 1, c2 - c1 + 1];
}

const display = (v) =>
  v === null || v === undefined
    ? ''
    : v instanceof Date
      ? v.toISOString()
      : typeof v === 'boolean'
        ? String(v).toUpperCase()
        : String(v);

export class Sheet {
  constructor(ss, name, id) {
    this.ss = ss;
    this.name = name;
    this.id = id;
    this.grid = []; // [row][col] = {v, f, note}
  }
  cell(r, c, create) {
    if (!create) return this.grid[r - 1]?.[c - 1];
    while (this.grid.length < r) this.grid.push([]);
    const row = this.grid[r - 1];
    if (!row[c - 1]) row[c - 1] = { v: '', f: '', note: '' };
    return row[c - 1];
  }
  val(r, c) {
    return this.cell(r, c)?.v ?? '';
  }
  getName() {
    return this.name;
  }
  getSheetId() {
    return this.id;
  }
  getParent() {
    return this.ss;
  }
  getMaxRows() {
    return Math.max(1000, this.grid.length + 10);
  }
  getMaxColumns() {
    return 30;
  }
  getLastRow() {
    for (let r = this.grid.length; r >= 1; r--)
      if ((this.grid[r - 1] ?? []).some((x) => x && (x.v !== '' || x.f))) return r;
    return 0;
  }
  getLastColumn() {
    return Math.max(
      0,
      ...this.grid.map((row) => row.reduce((m, x, i) => (x && (x.v !== '' || x.f) ? i + 1 : m), 0)),
    );
  }
  appendRow(vals) {
    const r = this.getLastRow() + 1;
    vals.forEach((v, i) => (this.cell(r, i + 1, true).v = v));
  }
  insertRowBefore(r) {
    this.grid.splice(r - 1, 0, []);
  }
  insertRowsAfter() {}
  insertColumnsAfter() {}
  deleteRow(r) {
    this.grid.splice(r - 1, 1);
  }
  deleteRows(r, n) {
    this.grid.splice(r - 1, n);
  }
  getConditionalFormatRules() {
    return [];
  }
  getBandings() {
    return [];
  }
  getProtections() {
    return [];
  }
  getCharts() {
    return [];
  }
  getFilter() {
    return null;
  }
  getDataRange() {
    return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn()));
  }
  clear() {
    this.grid = [];
  }
  getRange(a, b, nr = 1, nc = 1) {
    const [row, col, rows, cols] = typeof a === 'string' ? a1(a) : [a, b, nr, nc];
    return makeRange(this, row, col, rows, cols);
  }
}
for (const m of [
  'setFrozenRows',
  'setFrozenColumns',
  'setColumnWidth',
  'setColumnWidths',
  'setRowHeight',
  'setRowHeightsForced',
  'setTabColor',
  'setConditionalFormatRules',
  'clearConditionalFormatRules',
  'hideColumns',
  'insertChart',
  'removeChart',
  'showSheet',
  'setHiddenGridlines',
]) {
  Sheet.prototype[m] = function () {
    return this;
  };
}
Sheet.prototype.newChart = () => any('chart');
Sheet.prototype.protect = () => any('protection');
Sheet.prototype.hideSheet = function () {
  this.hidden = true;
  return this;
};
Sheet.prototype.isSheetHidden = function () {
  return !!this.hidden;
};

function makeRange(sh, row, col, rows, cols) {
  const each = (fn) =>
    Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => fn(row + i, col + j)));
  let p;
  const r = {
    getValues: () => each((i, j) => sh.val(i, j)),
    getDisplayValues: () => each((i, j) => display(sh.val(i, j))),
    getValue: () => sh.val(row, col),
    getDisplayValue: () => display(sh.val(row, col)),
    setValues: (vals) => (
      vals.forEach((rv, i) =>
        rv.forEach((v, j) => Object.assign(sh.cell(row + i, col + j, true), { v, f: '' })),
      ),
      p
    ),
    setValue: (v) => (each((i, j) => Object.assign(sh.cell(i, j, true), { v, f: '' })), p),
    setFormula: (f) => (Object.assign(sh.cell(row, col, true), { f, v: '' }), p),
    setFormulas: (fs) => (
      fs.forEach((rv, i) =>
        rv.forEach((f, j) => Object.assign(sh.cell(row + i, col + j, true), { f, v: '' })),
      ),
      p
    ),
    setFormulaR1C1: (f) => (Object.assign(sh.cell(row, col, true), { f, v: '' }), p),
    getFormula: () => sh.cell(row, col)?.f ?? '',
    getFormulas: () => each((i, j) => sh.cell(i, j)?.f ?? ''),
    clearContent: () => (
      each((i, j) => {
        const c = sh.cell(i, j);
        if (c) Object.assign(c, { v: '', f: '' });
      }),
      p
    ),
    getNote: () => sh.cell(row, col)?.note ?? '',
    setNote: (n) => ((sh.cell(row, col, true).note = n), p),
    setNotes: (ns) => (
      ns.forEach((rv, i) => rv.forEach((n, j) => (sh.cell(row + i, col + j, true).note = n))),
      p
    ),
    clearNote: () => ((sh.cell(row, col, true).note = ''), p),
    insertCheckboxes: () => p,
    getRow: () => row,
    getColumn: () => col,
    getLastRow: () => row + rows - 1,
    getLastColumn: () => col + cols - 1,
    getNumRows: () => rows,
    getNumColumns: () => cols,
    getSheet: () => sh,
    offset: (dr, dc, nr = rows, nc = cols) => makeRange(sh, row + dr, col + dc, nr, nc),
    getA1Notation: () => `R${row}C${col}`,
    isPartOfMerge: () => true,
    getDataValidations: () => each(() => null),
    getNumberFormats: () => each(() => ''),
    getBackgrounds: () => each(() => '#ffffff'),
    createTextFinder: (text) => {
      const hits = [];
      each((i, j) => String(sh.val(i, j)) === String(text) && hits.push(i));
      const tf = {
        matchEntireCell: () => tf,
        findNext: () => (hits.length ? { getRow: () => hits[0] } : null),
        findAll: () => hits.map((h) => ({ getRow: () => h })),
      };
      return tf;
    },
  };
  p = new Proxy(r, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : () => p) });
  return p;
}

/** Розбір CSV (як Utilities.parseCsv). */
export function parseCsv(text) {
  const rows = [];
  let row = [],
    cell = '',
    q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Utilities.formatDate із токенами SimpleDateFormat, які використовує код. */
export function formatDate(d, tz, pattern) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  const dow = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[parts.weekday];
  const local = Date.UTC(
    +parts.year,
    +parts.month - 1,
    +parts.day,
    +parts.hour,
    +parts.minute,
    +parts.second,
  );
  const off = Math.round((local - Math.floor(d.getTime() / 1000) * 1000) / 60000);
  const xxx =
    (off >= 0 ? '+' : '-') +
    String(Math.floor(Math.abs(off) / 60)).padStart(2, '0') +
    ':' +
    String(Math.abs(off) % 60).padStart(2, '0');
  const T = {
    yyyy: parts.year,
    MM: parts.month,
    dd: parts.day,
    HH: parts.hour,
    H: String(+parts.hour),
    mm: parts.minute,
    m: String(+parts.minute),
    ss: parts.second,
    s: String(+parts.second),
    u: String(dow),
    XXX: xxx,
  };
  return pattern.replace(/'([^']*)'|yyyy|MM|dd|HH|H|mm|m|ss|s|u|XXX/g, (tok, lit) =>
    lit !== undefined ? lit : T[tok],
  );
}

/**
 * Середовище: таблиця, властивості, кеш, Drive, мережа.
 * fetchHandler(url, opts) → {code, body} — відповіді Telegram/Vercel/Turnstile.
 */
export function makeEnv({ props = {}, fetchHandler, order = 'alpha', locale = 'en_US' } = {}) {
  let nextSheetId = 100;
  const sheets = new Map();
  const named = new Map();
  const ss = {
    getSheetByName: (n) => sheets.get(n) ?? null,
    insertSheet: (n) => (sheets.set(n, new Sheet(ss, n, nextSheetId++)), sheets.get(n)),
    getSheets: () => [...sheets.values()],
    deleteSheet: (s) => sheets.delete(s.name),
    setNamedRange: (n, r) => named.set(n, r),
    getRangeByName: (n) => named.get(n) ?? null,
    getId: () => 'SS_ID',
    getSpreadsheetLocale: () => locale,
    getUrl: () => 'https://docs.google.com/spreadsheets/d/SS_ID/edit',
    getName: () => 'Ресурс Кабель — CRM',
    setActiveSheet: () => ss,
    moveActiveSheet: () => ss,
    toast: () => ss,
  };
  for (const m of ['setSpreadsheetTimeZone', 'setSpreadsheetLocale']) ss[m] = () => ss;
  // Як у Google: неіснуюча константа enum → undefined → «Аргумент не може бути нульовим»
  ss.setRecalculationInterval = (v) => {
    if (v === undefined || v === null)
      throw new Error('Аргумент не може бути нульовим: recalculationInterval');
    ss.recalc = v;
    return ss;
  };

  const propStore = new Map(Object.entries(props));
  const cache = new Map();
  const fetches = [];
  const files = [];
  let folderSeq = 0;
  const folders = new Map();
  const folder = (name) => {
    const id = 'F' + ++folderSeq;
    const f = {
      name,
      id,
      children: [],
      files: [],
      trashed: false,
      getId: () => id,
      getName: () => name,
      getUrl: () => `https://drive.google.com/drive/folders/${id}`,
      getSharingAccess: () => 'PRIVATE',
      getFoldersByName: (n) => {
        const list = f.children.filter((c) => c.name === n);
        return { hasNext: () => list.length > 0, next: () => list.shift() };
      },
      createFolder: (n) => {
        const c = folder(n);
        f.children.push(c);
        return c;
      },
      createFile: (blob) => {
        f.files.push(blob);
        files.push(blob);
        return blob;
      },
      getFiles: () => {
        const l = [...f.files];
        return {
          hasNext: () => l.length > 0,
          next: () => {
            const b = l.shift();
            return {
              getName: () => b.name,
              getMimeType: () => b.mime,
              getBlob: () => ({ getBytes: () => b.bytes }),
            };
          },
        };
      },
      setTrashed: (v) => (f.trashed = v),
    };
    folders.set(id, f);
    return f;
  };
  const root = folder('root');

  const ctx = {
    console: { log() {}, error() {}, warn() {} },
    Date, // спільний з тестами, щоб працював instanceof Date
    SpreadsheetApp: new Proxy(
      {
        getActive: () => ss,
        getActiveSpreadsheet: () => ss,
        flush() {},
        getUi: () => ({ alert() {}, createMenu: () => any('menu') }),
        // Справжній набір значень: ON_CHANGE, MINUTE, HOUR (інших немає)
        RecalculationInterval: Object.freeze({ ON_CHANGE: 'ON_CHANGE', MINUTE: 'MINUTE', HOUR: 'HOUR' }),
      },
      { get: (t, k) => (k in t ? t[k] : any(`SpreadsheetApp.${String(k)}`)) },
    ),
    Charts: any('Charts'),
    Sheets: { Spreadsheets: { get: () => ({ sheets: [] }), batchUpdate: () => ({}) } },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (propStore.has(k) ? propStore.get(k) : null),
        setProperty: (k, v) => propStore.set(k, String(v)),
        deleteProperty: (k) => propStore.delete(k),
        getProperties: () => Object.fromEntries(propStore),
        getKeys: () => [...propStore.keys()],
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => cache.get(k) ?? null,
        getAll: (ks) => Object.fromEntries(ks.filter((k) => cache.has(k)).map((k) => [k, cache.get(k)])),
        put: (k, v) => cache.set(k, v),
        remove: (k) => cache.delete(k),
      }),
    },
    LockService: {
      getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }),
      getDocumentLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }),
    },
    Utilities: {
      formatDate,
      base64Decode: (s) => [...Buffer.from(s, 'base64')],
      base64Encode: (b) => Buffer.from(typeof b === 'string' ? b : b).toString('base64'),
      computeDigest: (_a, s) => [...Buffer.from(String(s))].slice(0, 16),
      DigestAlgorithm: { MD5: 'MD5' },
      Charset: { UTF_8: 'UTF-8' },
      newBlob: (bytes, mime, name) => ({ bytes, mime, name, getBytes: () => bytes }),
      parseCsv,
      getUuid: () => 'uuid',
      sleep() {},
    },
    DriveApp: {
      createFolder: (n) => {
        const f = folder(n);
        root.children.push(f);
        return f;
      },
      getFolderById: (id) => {
        const f = folders.get(id);
        if (!f) throw new Error('no folder ' + id);
        return f;
      },
      getFileById: () => ({ getSharingAccess: () => 'PRIVATE', getEditors: () => [], makeCopy() {} }),
      getFilesByName: () => ({ hasNext: () => false }),
      Access: { PRIVATE: 'PRIVATE' },
    },
    UrlFetchApp: {
      fetch: (url, opts = {}) => {
        fetches.push({ url, opts });
        const r = (fetchHandler ?? (() => ({ code: 200, body: '{"ok":true,"result":{"message_id":1}}' })))(
          url,
          opts,
        );
        return { getResponseCode: () => r.code, getContentText: () => r.body };
      },
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (content) => {
        const o = { content, mime: '', setMimeType: (m) => ((o.mime = m), o) };
        return o;
      },
    },
    HtmlService: {
      createHtmlOutput: (html) => {
        const o = { html, setTitle: () => o };
        return o;
      },
    },
    Session: { getActiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    ScriptApp: {
      getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/X/exec' }),
      getProjectTriggers: () => [],
      newTrigger: () => any('trigger'),
      deleteTrigger() {},
      WeekDay: { SUNDAY: 'SUNDAY' },
    },
  };
  vm.createContext(ctx);
  // Apps Script (і clasp push) виконує файли за абеткою — так само й тут, щоб ловити
  // звернення на верхньому рівні до констант з інших файлів. order: 'reverse' — перевірка у зворотному порядку.
  const gsFiles = [...GS_FILES].sort();
  if (order === 'reverse') gsFiles.reverse();
  const code = gsFiles.map((f) => readFileSync(new URL(f, DIR), 'utf8')).join('\n;\n');
  // const/let верхнього рівня не стають властивостями контексту — експортуємо явно
  const exportNames = [...code.matchAll(/^(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)/gm)].map(
    (m) => m[1],
  );
  vm.runInContext(code + `\n;globalThis.__x = { ${[...new Set(exportNames)].join(', ')} };`, ctx, {
    filename: 'apps-script.gs',
  });
  return { gs: ctx.__x, ctx, ss, sheets, propStore, cache, fetches, files, folders };
}

/** Перелік .gs файлів у теці (щоб тест помітив новий файл, не доданий у GS_FILES). */
export const allGsFiles = () =>
  readdirSync(DIR)
    .filter((f) => f.endsWith('.gs'))
    .sort();
