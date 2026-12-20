// In-browser SQL Server "simulator" for practice activities.
// Runs real SQL with SQLite (sql.js, WebAssembly) and translates the common T-SQL that
// LO2 teaches: CREATE / DROP / ALTER DATABASE ... MODIFY NAME, USE, GO, SELECT TOP n [PERCENT],
// sys.databases, sys.tables, N'strings'. Error messages are rewritten to look like SSMS.

const SQLJS = 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/';
let sqlPromise = null;

export function loadSQL() {
  if (!sqlPromise) {
    sqlPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `${SQLJS}sql-wasm.js`;
      s.onload = () => window.initSqlJs({ locateFile: (f) => SQLJS + f }).then(resolve, reject);
      s.onerror = () => reject(new Error('Could not load the SQL practice engine. Check your internet connection and reload.'));
      document.head.append(s);
    }).catch((e) => { sqlPromise = null; throw e; });
  }
  return sqlPromise;
}

/* ---------- text helpers ---------- */
const normaliseQuotes = (s) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"');
const stripComments = (s) => s.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
function stripLeadingComments(s) {
  let prev;
  do { prev = s; s = s.replace(/^\s*(--[^\n]*(\n|$)|\/\*[\s\S]*?\*\/)/, ''); } while (s !== prev);
  return s;
}

const STARTERS = new Set(['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'CREATE', 'DROP', 'ALTER', 'USE', 'GO', 'WITH']);

/** Split a script into statements on ; and GO lines, ignoring ; inside strings, [names] and comments. */
export function splitStatements(sql) {
  const out = [];
  let cur = '';
  let i = 0;
  let depth = 0;
  while (i < sql.length) {
    const c = sql[i];
    const n = sql[i + 1];
    if (c === '-' && n === '-') {
      const e = sql.indexOf('\n', i);
      const end = e < 0 ? sql.length : e;
      cur += sql.slice(i, end); i = end; continue;
    }
    if (c === '/' && n === '*') {
      const e = sql.indexOf('*/', i + 2);
      const end = e < 0 ? sql.length : e + 2;
      cur += sql.slice(i, end); i = end; continue;
    }
    if (c === "'" || c === '"' || c === '[') {
      const close = c === '[' ? ']' : c;
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === close) {
          if (close !== ']' && sql[j + 1] === close) { j += 2; continue; }
          break;
        }
        j++;
      }
      cur += sql.slice(i, j + 1); i = j + 1; continue;
    }
    if (c === ';') { out.push(cur); cur = ''; depth = 0; i++; continue; }
    if (c === '(') depth++;
    if (c === ')') depth = Math.max(0, depth - 1);
    // Like SSMS, allow statements on new lines without semicolons:
    // split before a line that starts a new statement (outside brackets).
    if (c === '\n' && depth === 0 && stripComments(cur).trim()) {
      const next = sql.slice(i + 1).match(/^\s*([A-Za-z]+)/);
      const lastWord = (stripComments(cur).trim().match(/([A-Za-z]+)\s*$/) || [])[1]?.toUpperCase();
      const body = stripComments(cur).trim().toUpperCase();
      const insertSelect = body.startsWith('INSERT') && !/\b(VALUES|SELECT)\b/.test(body);
      if (next && STARTERS.has(next[1].toUpperCase()) && !['UNION', 'ALL', 'EXCEPT', 'INTERSECT'].includes(lastWord)
        && !(insertSelect && next[1].toUpperCase() === 'SELECT')) {
        out.push(cur); cur = ''; i++; continue;
      }
    }
    cur += c; i++;
  }
  out.push(cur);
  return out
    .flatMap((s) => s.split(/^[ \t]*GO[ \t]*$/im))
    .filter((s) => stripComments(s).trim());
}

// Database-level commands, one per line (T-SQL lets them appear without semicolons).
const NAME = '\\[?([A-Za-z_][\\w]*)\\]?';
const DBCMD = new RegExp(
  `^\\s*(?:(USE)\\s+${NAME}`
  + `|(CREATE)\\s+DATABASE\\s+${NAME}`
  + `|(DROP)\\s+DATABASE\\s+(?:IF\\s+EXISTS\\s+)?${NAME}`
  + `|(ALTER)\\s+DATABASE\\s+${NAME}\\s+MODIFY\\s+NAME\\s*=\\s*${NAME})[ \\t]*(?:\\r?\\n|$)`, 'i',
);

function friendly(msg) {
  let m;
  if ((m = msg.match(/no such table: (\S+)/))) return `Invalid object name '${m[1]}'.`;
  if ((m = msg.match(/no such column: (\S+)/))) return `Invalid column name '${m[1]}'.`;
  if ((m = msg.match(/table (\S+) already exists/))) return `There is already an object named '${m[1]}' in the database.`;
  if (/UNIQUE constraint failed|PRIMARY KEY/.test(msg)) return 'Violation of PRIMARY KEY constraint. Cannot insert duplicate key.';
  if ((m = msg.match(/(\d+) values for (\d+) columns/))) return 'Column name or number of supplied values does not match table definition.';
  if ((m = msg.match(/table \S+ has (\d+) columns but (\d+) values were supplied/))) return 'Column name or number of supplied values does not match table definition.';
  if ((m = msg.match(/near "([^"]*)": syntax error/))) return `Incorrect syntax near '${m[1]}'.`;
  if (/incomplete input/.test(msg)) return 'Incorrect syntax: the statement is incomplete. Check for a missing ) or closing quote.';
  return msg;
}

/* ---------- the simulator ---------- */
export class Sim {
  /**
   * @param SQL     the sql.js module from loadSQL()
   * @param setup   SQL run first (e.g. create and fill tables)
   * @param db      name of the database that setup runs in and that starts selected
   */
  constructor(SQL, { setup = '', db = null } = {}) {
    this.SQL = SQL;
    this.dbs = new Map([['master', new SQL.Database()]]);
    this.current = 'master';
    this.log = [];
    if (db) { this.dbs.set(db, new SQL.Database()); this.current = db; }
    if (setup) this.dbs.get(this.current).exec(setup);
  }

  find(name) {
    const lower = String(name).toLowerCase();
    for (const k of this.dbs.keys()) if (k.toLowerCase() === lower) return k;
    return null;
  }

  close() { this.dbs.forEach((d) => d.close()); }

  /** Run a script. Returns a list of {type:'table'|'msg'|'error', ...}. Stops at the first error. */
  run(sql) {
    const out = [];
    for (const stmt of splitStatements(normaliseQuotes(sql))) {
      let rest = stmt;
      for (;;) {
        rest = stripLeadingComments(rest);
        const m = rest.match(DBCMD);
        if (!m) break;
        const r = this.dbCommand(m);
        out.push(r);
        if (r.type === 'error') return out;
        rest = rest.slice(m[0].length);
      }
      if (!stripComments(rest).trim()) continue;
      const r = this.exec(rest);
      out.push(r);
      if (r.type === 'error') return out;
    }
    if (!out.length) out.push({ type: 'msg', text: 'Nothing to run. Type some SQL first.' });
    return out;
  }

  dbCommand(m) {
    const ok = { type: 'msg', text: 'Commands completed successfully.' };
    if (m[1]) { // USE
      const k = this.find(m[2]);
      if (!k) return { type: 'error', text: `Database '${m[2]}' does not exist. Make sure that the name is entered correctly.` };
      this.current = k;
      return { type: 'msg', text: `Changed database context to '${k}'.` };
    }
    if (m[3]) { // CREATE DATABASE
      const name = m[4];
      if (this.find(name)) return { type: 'error', text: `Database '${name}' already exists. Choose a different database name.` };
      this.dbs.set(name, new this.SQL.Database());
      this.log.push(`CREATE ${name}`);
      return ok;
    }
    if (m[5]) { // DROP DATABASE
      const k = this.find(m[6]);
      if (!k) return { type: 'error', text: `Cannot drop the database '${m[6]}', because it does not exist or you do not have permission.` };
      if (k === 'master') return { type: 'error', text: 'Cannot drop the system database master.' };
      if (k === this.current) return { type: 'error', text: `Cannot drop database "${k}" because it is currently in use. (Tip: run USE master; first.)` };
      this.dbs.get(k).close();
      this.dbs.delete(k);
      this.log.push(`DROP ${k}`);
      return ok;
    }
    if (m[7]) { // ALTER DATABASE ... MODIFY NAME
      const k = this.find(m[8]);
      const to = m[9];
      if (!k) return { type: 'error', text: `Database '${m[8]}' does not exist. Make sure that the name is entered correctly.` };
      if (k === 'master') return { type: 'error', text: 'Cannot rename the system database master.' };
      if (k === this.current) return { type: 'error', text: 'The database could not be exclusively locked to perform the operation. (Tip: you cannot rename the database you are using; run USE master; first.)' };
      if (this.find(to) && this.find(to) !== k) return { type: 'error', text: `The database name '${to}' already exists.` };
      const d = this.dbs.get(k);
      this.dbs.delete(k);
      this.dbs.set(to, d);
      this.log.push(`RENAME ${k} ${to}`);
      return { type: 'msg', text: `The database name '${to}' has been set.` };
    }
    return ok;
  }

  translate(s) {
    // SELECT [DISTINCT] TOP n [PERCENT] ...  →  ... LIMIT x
    const top = s.match(/^(\s*SELECT\s+(?:DISTINCT\s+)?)TOP\s*\(?\s*(\d+)\s*\)?\s+(PERCENT\s+)?(WITH\s+TIES\s+)?/i);
    if (top) {
      if (top[4]) throw new Error('WITH TIES works in SQL Server but is not supported in this practice editor.');
      const n = Number(top[2]);
      let limit = String(n);
      if (top[3]) {
        const from = s.match(/\bFROM\s+(\[?\w+\]?)/i);
        limit = from ? `(SELECT (COUNT(*) * ${n} + 99) / 100 FROM ${from[1]})` : String(n);
      }
      s = `${top[1]}${s.slice(top[0].length)}\nLIMIT ${limit}`;
    }
    const names = [...this.dbs.keys()].map((k) => `('${k}')`).join(',');
    return s
      .replace(/\bsys\.databases\b/gi, `(SELECT column1 AS name FROM (VALUES ${names}))`)
      .replace(/\bsys\.tables\b/gi, "(SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite%')")
      .replace(/\bN'/g, "'");
  }

  exec(stmt) {
    const db = this.dbs.get(this.current);
    try {
      const sql = this.translate(stmt);
      const st = db.prepare(sql);
      try {
        const columns = st.getColumnNames();
        const rows = [];
        while (st.step()) rows.push(st.get());
        if (columns.length) return { type: 'table', columns, rows };
      } finally { st.free(); }
      const verb = stripLeadingComments(stmt).trim().split(/\s+/)[0].toUpperCase();
      if (['INSERT', 'UPDATE', 'DELETE'].includes(verb)) {
        const n = db.getRowsModified();
        return { type: 'msg', text: `(${n} row${n === 1 ? '' : 's'} affected)` };
      }
      return { type: 'msg', text: 'Commands completed successfully.' };
    } catch (e) {
      return { type: 'error', text: friendly(e.message) };
    }
  }

  /** Run one query (in a named database, or the current one) and return its table, or {error}. */
  query(sql, dbName = null) {
    const saved = this.current;
    if (dbName) {
      const k = this.find(dbName);
      if (!k) return { error: `Database '${dbName}' was not found.` };
      this.current = k;
    }
    const r = this.exec(sql);
    this.current = saved;
    if (r.type === 'error') return { error: r.text };
    return r.type === 'table' ? r : { columns: [], rows: [] };
  }
}

/* ---------- comparing results ---------- */
const norm = (v) => (v === null || v === undefined ? null : typeof v === 'number' ? Number(v) : String(v).trim());
const rowKey = (r) => JSON.stringify(r.map(norm));

/** Compare two result tables. Returns null if equal, else a short reason. */
export function compareTables(got, want, { ordered = false, shape = false } = {}) {
  if (!got) return 'Your SQL did not return any result set. Did you finish with a SELECT?';
  if (got.columns.length !== want.columns.length) {
    return `Expected ${want.columns.length} column${want.columns.length === 1 ? '' : 's'}, but your result has ${got.columns.length}.`;
  }
  if (got.rows.length !== want.rows.length) {
    return `Expected ${want.rows.length} row${want.rows.length === 1 ? '' : 's'}, but your result has ${got.rows.length}.`;
  }
  if (shape) return null;
  const gc = got.columns.map((c) => c.toLowerCase());
  const wc = want.columns.map((c) => c.toLowerCase());
  if (gc.join() !== wc.join() && [...gc].sort().join() === [...wc].sort().join()) {
    return `You have the right columns, but in a different order. List them as: ${want.columns.join(', ')}.`;
  }
  const a = got.rows.map(rowKey);
  const b = want.rows.map(rowKey);
  if (ordered) {
    if (a.every((x, i) => x === b[i])) return null;
    const sa = [...a].sort().join('|');
    const sb = [...b].sort().join('|');
    return sa === sb ? 'You have the right rows, but in the wrong order. Check your ORDER BY.' : 'The values in your result are not the ones asked for.';
  }
  if ([...a].sort().join('|') === [...b].sort().join('|')) return null;
  return 'The values in your result are not the ones asked for. Check the columns (and their order) and any filters.';
}

export const lastTable = (out) => [...out].reverse().find((o) => o.type === 'table') || null;
