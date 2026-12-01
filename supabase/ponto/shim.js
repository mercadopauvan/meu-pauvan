// Camada que imita os serviços do Google Apps Script sobre os dados do Supabase (v127, 01/12/2026).
// O Ponto.gs roda sem mudanças em cima disto.
const OFF = 4 * 3600e3; // Cuiabá = UTC-4 (sem horário de verão)

export class PDate extends Date {
  constructor(...a) {
    if (a.length >= 2) { const [y, m, d = 1, h = 0, mi = 0, s = 0, ms = 0] = a; super(Date.UTC(y, m, d, h, mi, s, ms) + OFF); }
    else if (a.length === 1) super(a[0] instanceof Date ? a[0].getTime() : a[0]);
    else super();
  }
  _l() { return new Date(this.getTime() - OFF); }
  getFullYear() { return this._l().getUTCFullYear(); }
  getMonth() { return this._l().getUTCMonth(); }
  getDate() { return this._l().getUTCDate(); }
  getDay() { return this._l().getUTCDay(); }
  getHours() { return this._l().getUTCHours(); }
  getMinutes() { return this._l().getUTCMinutes(); }
  getSeconds() { return this._l().getUTCSeconds(); }
}

const z2 = (n) => (n < 10 ? '0' : '') + n;
export function formatDate(d, tz, fmt) {
  const l = new Date((d instanceof Date ? d.getTime() : +d) - OFF);
  const P = { yyyy: String(l.getUTCFullYear()), yy: String(l.getUTCFullYear()).slice(-2), MM: z2(l.getUTCMonth() + 1), dd: z2(l.getUTCDate()),
    HH: z2(l.getUTCHours()), mm: z2(l.getUTCMinutes()), ss: z2(l.getUTCSeconds()), u: String(l.getUTCDay() || 7) };
  return String(fmt).replace(/'([^']*)'|yyyy|yy|MM|dd|HH|mm|ss|u/g, (m, lit) => (lit !== undefined ? lit : P[m]));
}
export function parseDate(s, tz, fmt) {
  const ord = []; const re = String(fmt).replace(/yyyy|MM|dd|HH|mm|ss/g, (m) => { ord.push(m); return '(\\d+)'; });
  const m = String(s).match(new RegExp('^' + re)); if (!m) throw new Error('data inválida: ' + s);
  const v = { yyyy: 1970, MM: 1, dd: 1, HH: 0, mm: 0, ss: 0 }; ord.forEach((k, i) => (v[k] = +m[i + 1]));
  return new PDate(v.yyyy, v.MM - 1, v.dd, v.HH, v.mm, v.ss);
}

function disp(x) {
  if (x == null) return '';
  if (typeof x === 'string') return x;
  if (typeof x === 'boolean') return x ? 'TRUE' : 'FALSE';
  if (x instanceof Date) return formatDate(x, '', 'dd/MM/yyyy HH:mm:ss');
  return String(x);
}
const vazio = (r) => !r || !r.some((c) => c != null && c !== '');

// snap = { versao, abas: { nome: [[...linha1], [...linha2], ...] }, props: {k:v} }
export function criarEnv(snap, quem) {
  const ops = [], propsMud = {}, anexos = [], pushes = [], folhas = {};
  function folha(nome) {
    if (folhas[nome]) return folhas[nome];
    if (!snap.abas[nome]) return null;
    return (folhas[nome] = new Folha(nome, snap.abas[nome].map((r) => (r ? r.slice() : []))));
  }
  class Folha {
    constructor(nome, rows) { this.nome = nome; this.rows = rows; }
    getName() { return this.nome; }
    getLastRow() { let i = this.rows.length; while (i > 0 && vazio(this.rows[i - 1])) i--; return i; }
    getLastColumn() { let w = 0; for (const r of this.rows) { if (!r) continue; for (let j = r.length - 1; j >= w; j--) if (r[j] != null && r[j] !== '') { w = j + 1; break; } } return w; }
    getMaxRows() { return Math.max(this.rows.length, 1000); }
    getDataRange() { return new Faixa(this, 1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
    getRange(r, c, nr, nc) { if (typeof r === 'string') throw new Error('getRange(A1) não suportado'); return new Faixa(this, r, c || 1, nr || 1, nc || 1); }
    deleteRow(r) { this.rows.splice(r - 1, 1); ops.push({ t: 'd', a: this.nome, r }); return this; }
    deleteRows(r, n) { for (let i = 0; i < n; i++) this.deleteRow(r); return this; }
    appendRow(v) { this.getRange(this.getLastRow() + 1, 1, 1, v.length).setValues([v]); return this; }
    setFrozenRows() { return this; }
    _grava(r, c, v) {
      const vals = v.map((l) => l.map(disp));
      for (let i = 0; i < vals.length; i++) {
        while (this.rows.length < r + i) this.rows.push([]);
        const row = this.rows[r + i - 1] || (this.rows[r + i - 1] = []);
        while (row.length < c - 1 + vals[i].length) row.push('');
        for (let j = 0; j < vals[i].length; j++) row[c - 1 + j] = vals[i][j];
      }
      ops.push({ t: 'w', a: this.nome, r, c, v: vals });
    }
  }
  class Faixa {
    constructor(f, r, c, nr, nc) { this.f = f; this.r = r; this.c = c; this.nr = nr; this.nc = nc; }
    getDisplayValues() {
      const out = [];
      for (let i = 0; i < this.nr; i++) { const row = this.f.rows[this.r - 1 + i] || [], l = []; for (let j = 0; j < this.nc; j++) { const x = row[this.c - 1 + j]; l.push(x == null ? '' : String(x)); } out.push(l); }
      return out;
    }
    getValues() { return this.getDisplayValues(); }
    getDisplayValue() { return this.getDisplayValues()[0][0]; }
    getValue() { return this.getDisplayValue(); }
    setValues(v) {
      if (v.length !== this.nr || v.some((l) => l.length !== this.nc)) throw new Error('setValues: tamanho não bate com a faixa (' + this.nr + 'x' + this.nc + ')');
      this.f._grava(this.r, this.c, v); return this;
    }
    setValue(x) { const v = []; for (let i = 0; i < this.nr; i++) { const l = []; for (let j = 0; j < this.nc; j++) l.push(x); v.push(l); } this.f._grava(this.r, this.c, v); return this; }
    setNumberFormat() { return this; }
    setFontWeight() { return this; }
    clearContent() { const v = []; for (let i = 0; i < this.nr; i++) v.push(new Array(this.nc).fill('')); this.f._grava(this.r, this.c, v); return this; }
    getRow() { return this.r; }
    getColumn() { return this.c; }
    getNumRows() { return this.nr; }
    getSheet() { return this.f; }
  }
  const planilha = {
    getSheetByName: (n) => folha(n),
    insertSheet: (n) => { ops.push({ t: 'n', a: n }); return folha(n) || (folhas[n] = new Folha(n, [])); },
    getName: () => 'PONTO PAUVAN',
    getSheets: () => Object.keys(snap.abas).map(folha),
  };
  const props = {
    getProperty: (k) => (k in propsMud ? propsMud[k] : (snap.props[k] ?? null)),
    setProperty: (k, v) => { propsMud[k] = String(v); return props; },
    deleteProperty: (k) => { propsMud[k] = null; return props; },
    getProperties: () => { const o = { ...snap.props }; for (const k in propsMud) { if (propsMud[k] == null) delete o[k]; else o[k] = propsMud[k]; } return o; },
  };
  const cache = { get: () => null, getAll: () => ({}), put() {}, putAll() {}, remove() {}, removeAll() {} };
  const nao = (o) => () => { throw new Error(o + ' não disponível no Supabase'); };
  const env = {
    SpreadsheetApp: { openById: () => planilha, getActive: () => planilha },
    PropertiesService: { getScriptProperties: () => props },
    CacheService: { getScriptCache: () => cache },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {}, hasLock: () => true }) },
    Utilities: {
      formatDate, parseDate, getUuid: () => crypto.randomUUID(),
      newBlob: nao('newBlob'), base64Encode: nao('base64'), base64Decode: nao('base64'), base64EncodeWebSafe: nao('base64'), gzip: nao('gzip'), ungzip: nao('gzip'),
      computeDigest: nao('digest'), DigestAlgorithm: {}, sleep() {},
    },
    DriveApp: { getFolderById: nao('Drive'), getFoldersByName: nao('Drive'), getFileById: nao('Drive'), createFolder: nao('Drive') },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: nao('gatilhos') },
    Logger: { log: (...a) => console.log(...a) },
    Date: PDate,
    semAcento_: (s) => (s.normalize ? s.normalize('NFD').replace(/[̀-ͯ]/g, '') : s),
    quemDoToken_: () => quem || null,
    pinValidar: nao('PIN'), pinHash_: nao('PIN'),
    rhChave_: () => '',
    enviarPush_: (para, titulo, texto) => { pushes.push({ para, titulo, texto }); return { ok: true }; },
    anexo: (dataUrl, nome, data) => { anexos.push({ dataUrl, nome, data }); return '__ANEXO_' + (anexos.length - 1) + '__'; },
    push: (para, titulo, texto) => { pushes.push({ para, titulo, texto }); },
  };
  return { env, ops, propsMud, anexos, pushes, folhas, temProps: () => Object.keys(propsMud).length > 0 };
}

// corpo da função que monta o Ponto.gs com os serviços acima (roda em modo livre, como no Apps Script)
export function embrulhar(fonte) {
  const nomes = ['SpreadsheetApp', 'PropertiesService', 'CacheService', 'LockService', 'Utilities', 'DriveApp', 'ScriptApp', 'Logger', 'Date',
    'semAcento_', 'quemDoToken_', 'pinValidar', 'pinHash_', 'rhChave_', 'enviarPush_'];
  return nomes.map((n) => 'var ' + n + ' = env.' + n + ';').join('\n') + '\nvar tratar_ = undefined;\n' + fonte +
    '\n;P_SEM_CX = true;\nfunction pSalvarAnexo_(dataUrl, nome, data) { return env.anexo(dataUrl, nome, data); }\n' +
    'function pontoPush_(para, titulo, texto) { env.push(para, titulo, texto); return { ok: true }; }\n' +
    'return { pontoTratar_: pontoTratar_, pontoTratarU_: pontoTratarU_, pAchaUsuario_: pAchaUsuario_, pontoQuem_: pontoQuem_ };';
}
