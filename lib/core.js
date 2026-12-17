'use strict';
/**
 * PIVETA PINTURAS INDUSTRIAIS - Regras do servidor (Vercel + Neon Postgres)
 * Todas as permissões são validadas AQUI (servidor). O navegador só exibe.
 */
const crypto = require('crypto');
const { getDb, withTx, secretSeed } = require('./db');

const KINDS = ['paints', 'movements', 'clients', 'orders', 'company'];
const DESC_KINDS = ['orders', 'movements'];         // mais novo primeiro
const WEAK = ['admin', '123', '1234', '12345', '123456', 'senha', 'piveta', 'operador'];
const COOKIE = 'pv_sess';
const MAX_CHANGES = 500;
const MAX_RECORD_BYTES = 200 * 1024;

class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra || {}; }
}
const bad = (m) => new HttpError(400, m);
const forbidden = (m) => new HttpError(403, m || 'Sem permissão para esta ação.');

/* ----------------------------- Esquema ----------------------------- */
let _schemaPromise = null;
function ensureSchema() {
  if (!_schemaPromise) {
    _schemaPromise = withTx(async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(727001)');
      await c.query(`CREATE TABLE IF NOT EXISTS app_users (
        id text PRIMARY KEY, username text UNIQUE NOT NULL, name text NOT NULL,
        role text NOT NULL, pass_hash text NOT NULL, must_change boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now())`);
      await c.query(`CREATE TABLE IF NOT EXISTS app_records (
        kind text NOT NULL, id text NOT NULL, data jsonb NOT NULL, ver integer NOT NULL DEFAULT 1,
        ord bigint NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (kind, id))`);
      await c.query(`CREATE TABLE IF NOT EXISTS app_meta (key text PRIMARY KEY, n bigint NOT NULL DEFAULT 0)`);
      await c.query(`INSERT INTO app_meta (key, n) VALUES ('rev', 0) ON CONFLICT (key) DO NOTHING`);
      await c.query(`CREATE TABLE IF NOT EXISTS app_login_fails (
        k text PRIMARY KEY, cnt integer NOT NULL DEFAULT 0, until_ts bigint NOT NULL DEFAULT 0)`);
    }).catch((e) => { _schemaPromise = null; throw e; });
  }
  return _schemaPromise;
}
function _resetSchemaCache() { _schemaPromise = null; }

/* ------------------------ Senhas / sessão ------------------------- */
function scryptAsync(pw, salt) {
  return new Promise((res, rej) => crypto.scrypt(pw, salt, 32, { N: 16384, r: 8, p: 1 }, (e, k) => e ? rej(e) : res(k)));
}
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scryptAsync(String(pw), salt);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
async function verifyPassword(pw, stored) {
  try {
    const [alg, s, k] = String(stored).split('$');
    if (alg !== 'scrypt') return false;
    const key = await scryptAsync(String(pw), Buffer.from(s, 'base64'));
    const want = Buffer.from(k, 'base64');
    return key.length === want.length && crypto.timingSafeEqual(key, want);
  } catch (e) { return false; }
}
function validateNewPassword(pw) {
  if (!pw || String(pw).length < 6) return 'A senha deve ter pelo menos 6 caracteres.';
  if (String(pw).length > 100) return 'Senha muito longa.';
  if (WEAK.includes(String(pw).toLowerCase())) return 'Senha muito fácil. Escolha outra.';
  return null;
}
const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const secretKey = () => crypto.createHash('sha256').update(secretSeed()).digest();
const sign = (s) => b64u(crypto.createHmac('sha256', secretKey()).update(s).digest());
function safeEqual(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
const stamp = (passHash) => crypto.createHash('sha256').update(String(passHash)).digest('hex').slice(0, 12);

function makeToken(user, remember) {
  const payload = b64u(JSON.stringify({ u: user.id, s: stamp(user.pass_hash), e: Date.now() + (remember ? 30 : 1) * 86400000 }));
  return payload + '.' + sign(payload);
}
function parseCookies(h) {
  const out = {};
  String(h || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function cookieHeader(token, remember, secure) {
  let c = `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax`;
  if (secure) c += '; Secure';
  if (remember) c += `; Max-Age=${30 * 86400}`;
  return c;
}
const clearCookie = (secure) => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;

const pubUser = (u) => ({ id: u.id, username: u.username, name: u.name, role: u.role, mustChangePassword: !!u.must_change });

async function userFromReq(ctx, c) {
  const raw = parseCookies(ctx.headers.cookie)[COOKIE];
  if (!raw) return null;
  const [payload, sig] = raw.split('.');
  if (!payload || !sig || !safeEqual(sign(payload), sig)) return null;
  let p; try { p = JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString()); } catch (e) { return null; }
  if (!p || !p.u || p.e < Date.now()) return null;
  const { rows } = await (c || getDb()).query('SELECT * FROM app_users WHERE id = $1', [p.u]);
  const u = rows[0];
  if (!u || stamp(u.pass_hash) !== p.s) return null;
  return u;
}
async function requireUser(ctx, c) {
  const u = await userFromReq(ctx, c);
  if (!u) throw new HttpError(401, 'Sessão expirada. Faça login novamente.');
  return u;
}
const isSecure = (ctx) => /https/i.test(String(ctx.headers['x-forwarded-proto'] || ''));

/* ------------------------------ Dados ------------------------------ */
const num = (v) => Number(v);
const parseData = (d) => (typeof d === 'string' ? JSON.parse(d) : d);

async function currentRev(c) {
  const { rows } = await c.query(`SELECT n FROM app_meta WHERE key = 'rev'`);
  return rows[0] ? num(rows[0].n) : 0;
}

async function snapshot(user) {
  const db = getDb();
  const rev = await currentRev(db);
  const { rows } = await db.query('SELECT kind, id, data, ver, ord FROM app_records ORDER BY ord ASC, id ASC');
  const data = { paints: [], movements: [], clients: [], orders: [], company: null };
  rows.forEach((r) => {
    const rec = Object.assign({}, parseData(r.data), { _v: num(r.ver) });
    if (r.kind === 'company') data.company = rec;
    else if (data[r.kind]) data[r.kind].push(rec);
  });
  DESC_KINDS.forEach((k) => data[k].reverse());
  let users = [];
  if (user.role === 'admin') {
    const u = await db.query('SELECT * FROM app_users ORDER BY created_at ASC, id ASC');
    users = u.rows.map(pubUser);
  } else users = [pubUser(user)];
  return { rev, user: pubUser(user), data, users, osSeq: await readOsSeq(db) };
}

function sameExcept(a, b, ignore) {
  const ka = Object.keys(a || {}).filter((k) => !ignore.includes(k));
  const kb = Object.keys(b || {}).filter((k) => !ignore.includes(k));
  if (ka.length !== kb.length) return false;
  return ka.every((k) => JSON.stringify(a[k]) === JSON.stringify((b || {})[k]));
}

// Regras por perfil. Operador só pode: criar/editar OS e clientes, e mexer no saldo de tinta via OS.
function checkPermission(user, ch, existing) {
  if (user.role === 'admin') return;
  const { kind, op } = ch;
  if (kind === 'orders' && op === 'put') return;
  if (kind === 'clients' && op === 'put') return;
  if (kind === 'paints' && op === 'put' && existing &&
      sameExcept(ch.record, Object.assign(sanitizeRecord('paints', parseData(existing.data)), { id: ch.id }), ['stockKg', 'updatedAt', '_v'])) return;
  if (kind === 'movements' && op === 'put' && !existing && ['SAIDA_OS', 'DEVOLUCAO_OS'].includes(ch.record && ch.record.type)) return;
  throw forbidden('Esta ação é permitida somente para Administradores.');
}

/* ------------------- Limpeza dos registros (tipos) ------------------- */
// O navegador não é confiável: cada campo conhecido é convertido para o tipo certo antes de gravar.
// Assim um número vira número, um status só pode ser um dos 4 válidos e ids não carregam código.
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const STATUS = ['AGUARDANDO', 'EM PRODUÇÃO', 'CONCLUÍDO', 'CANCELADO'];
const MOV_TYPES = ['ENTRADA', 'SAIDA_OS', 'DEVOLUCAO_OS', 'SAIDA_MANUAL', 'AJUSTE'];

const T = {
  str: (n) => (v) => (v == null ? '' : String(v)).slice(0, n),
  num: (min, max) => (v) => { const x = Number(v); return Number.isFinite(x) ? Math.min(max, Math.max(min, Math.round(x * 1000) / 1000)) : 0; },
  int: (min, max) => (v) => { const x = parseInt(v, 10); return Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : 0; },
  bool: () => (v) => !!v,
  ref: () => (v) => (v && ID_RE.test(String(v)) ? String(v) : ''),
  oneOf: (list, dflt) => (v) => (list.includes(v) ? v : dflt),
  // v2.4: lista de retiradas de tinta [{kg, at, by}] (no máximo 50; vazias são descartadas)
  entries: () => (v) => (Array.isArray(v) ? v.slice(0, 50) : []).map((e) => {
    e = e && typeof e === 'object' ? e : {};
    const o = { kg: T.num(0, 100000)(e.kg), at: T.str(40)(e.at), by: T.str(120)(e.by) };
    if (e.legacy) o.legacy = true;
    return o;
  }).filter((e) => e.kg > 0)
};
const TS = T.str(40);
const SCHEMA = {
  orders: {
    osNumber: T.str(40), nfNumber: T.str(60), clientId: T.ref(), clientName: T.str(200),
    paintId: T.ref(), paintName: T.str(200), entryDate: T.str(20), status: T.oneOf(STATUS, 'AGUARDANDO'),
    cureTempC: T.int(0, 400), cureTimeMin: T.int(0, 600),
    cleaningManual: T.bool(), cleaningJateamento: T.bool(), cleaningBanhoQuimico: T.bool(),
    cleaningColaborador: T.str(120), cleaningDateTime: T.str(40),
    qtyRetiradaKg: T.num(0, 100000), qtyDevolvidaKg: T.num(0, 100000), qtyConsumoLiquidoKg: T.num(0, 100000),
    notes: T.str(4000), createdAt: TS, updatedAt: TS, notifiedAt: TS,
    createdBy: T.str(120), updatedBy: T.str(120),
    // v2.3: repintura (mesma tinta da OS, no máximo 2) e quantidade de peças (etiquetas)
    repintura: T.bool(), repintura2: T.bool(),
    rep1RetKg: T.num(0, 100000), rep1DevKg: T.num(0, 100000), rep1Motivo: T.str(60),
    rep2RetKg: T.num(0, 100000), rep2DevKg: T.num(0, 100000), rep2Motivo: T.str(60),
    qtyPecas: T.int(0, 999),
    // v2.4: retiradas somadas (o total vai para qtyRetiradaKg / rep1RetKg / rep2RetKg) e "sobra pesada" (0 kg também vale)
    retiradas: T.entries(), rep1Retiradas: T.entries(), rep2Retiradas: T.entries(),
    sobraOk: T.bool(), rep1SobraOk: T.bool(), rep2SobraOk: T.bool()
  },
  paints: {
    code: T.str(60), name: T.str(200), type: T.str(60), finish: T.str(60), brand: T.str(120), batch: T.str(80),
    stockKg: T.num(-1000000, 1000000), minStockKg: T.num(0, 1000000), defaultTempC: T.int(0, 400), defaultTimeMin: T.int(0, 600),
    createdAt: TS, updatedAt: TS
  },
  clients: {
    name: T.str(200), document: T.str(40), contact: T.str(120), phone: T.str(40), email: T.str(160), city: T.str(120),
    createdAt: TS, updatedAt: TS
  },
  movements: {
    date: T.str(40), paintId: T.ref(), paintName: T.str(200), type: T.oneOf(MOV_TYPES, 'AJUSTE'),
    qtyKg: T.num(0, 1000000), previousStockKg: T.num(-1000000, 1000000), resultingStockKg: T.num(-1000000, 1000000),
    nfNumber: T.str(60),                           // v2.5: nota da compra (opcional)
    user: T.str(120), osNumber: T.str(40), notes: T.str(1000)
  },
  company: {
    name: T.str(200), subtitle: T.str(200), address: T.str(400), lowStockThreshold: T.num(0, 100000),
    whatsappTemplate: T.str(1000)
  }
};
const r2 = (x) => Math.round(x * 100) / 100;

// Consumo da OS separado em pintura e repintura. Mesma conta no navegador (OS.calc em index.html).
function orderConsumption(o) {
  const n = (v) => Number(v) || 0;
  const part = (ret, dev) => Math.max(0, r2(n(ret) - n(dev)));
  const pintura = part(o.qtyRetiradaKg, o.qtyDevolvidaKg);
  const rep1 = o.repintura ? part(o.rep1RetKg, o.rep1DevKg) : 0;
  const rep2 = o.repintura && o.repintura2 ? part(o.rep2RetKg, o.rep2DevKg) : 0;
  return { pintura, rep1, rep2, rep: r2(rep1 + rep2), total: r2(pintura + rep1 + rep2) };
}

function sanitizeRecord(kind, rec) {
  const spec = SCHEMA[kind] || {};
  const out = {};
  Object.keys(rec || {}).forEach((k) => {
    if (k === '_v' || k === 'id') return;
    const v = rec[k];
    if (spec[k]) out[k] = spec[k](v);
    // campos extras (versões antigas): só valores simples, nunca objetos
    else if (typeof v === 'string') out[k] = v.slice(0, 2000);
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v;
  });
  if (kind === 'orders') {
    out.status = out.status || 'AGUARDANDO';
    out.qtyRetiradaKg = out.qtyRetiradaKg || 0;
    out.qtyDevolvidaKg = out.qtyDevolvidaKg || 0;
    // com lista de retiradas, o total é a soma da lista (a lista manda)
    [['retiradas', 'qtyRetiradaKg'], ['rep1Retiradas', 'rep1RetKg'], ['rep2Retiradas', 'rep2RetKg']].forEach(([lk, tk]) => {
      if (Array.isArray(out[lk]) && out[lk].length) out[tk] = r2(out[lk].reduce((s, e) => s + e.kg, 0));
    });
    // o consumo líquido é sempre recalculado aqui (não confia no valor enviado)
    // consumo da OS = pintura (retirada − sobra) + repinturas (cada uma retirada − sobra)
    out.qtyConsumoLiquidoKg = orderConsumption(out).total;
  }
  if (kind === 'paints' && out.stockKg == null) out.stockKg = 0;
  return out;
}

function validateChange(ch) {
  if (!ch || !KINDS.includes(ch.kind)) throw bad('Tipo de dado inválido.');
  if (ch.op !== 'put' && ch.op !== 'del') throw bad('Operação inválida.');
  if (typeof ch.id !== 'string' || !ID_RE.test(ch.id)) throw bad('Identificador inválido.');
  if (ch.kind === 'company' && ch.id !== 'main') throw bad('Identificador inválido.');
  if (ch.op === 'put') {
    if (!ch.record || typeof ch.record !== 'object' || Array.isArray(ch.record)) throw bad('Registro inválido.');
    if (JSON.stringify(ch.record).length > MAX_RECORD_BYTES) throw bad('Registro grande demais.');
    if (ch.kind === 'movements' && !MOV_TYPES.includes(ch.record.type)) throw bad('Tipo de movimentação inválido.');
    ch.record = Object.assign(sanitizeRecord(ch.kind, ch.record), { id: ch.id });
  }
}

/* Operador: o saldo de cada tinta só pode mudar exatamente o que as OS do mesmo envio consomem/devolvem. */
async function checkOperatorStock(c, changes, rows) {
  const exp = {};                                  // paintId -> variação esperada do saldo (kg)
  const add = (pid, v) => { if (pid) exp[pid] = (exp[pid] || 0) + v; };
  changes.forEach((ch, i) => {
    if (ch.kind !== 'orders' || ch.op !== 'put') return;
    const old = rows[i] ? parseData(rows[i].data) : null;
    const oldPaint = old && old.paintId ? old.paintId : '';
    const oldC = old ? Number(old.qtyConsumoLiquidoKg) || 0 : 0;
    const newPaint = ch.record.paintId || '';
    const newC = ch.record.qtyConsumoLiquidoKg || 0;
    let base = oldC;
    if (oldPaint && oldPaint !== newPaint) { add(oldPaint, oldC); base = 0; }   // estorna a tinta anterior
    if (newPaint) add(newPaint, -(newC - base));
  });
  const paintPuts = {};
  changes.forEach((ch, i) => { if (ch.kind === 'paints' && ch.op === 'put') paintPuts[ch.id] = { ch, row: rows[i] }; });
  const ids = Array.from(new Set(Object.keys(exp).concat(Object.keys(paintPuts))));
  for (const pid of ids) {
    const delta = exp[pid] || 0;
    let row = paintPuts[pid] ? paintPuts[pid].row : null;
    if (!paintPuts[pid]) {
      if (Math.abs(delta) < 0.0001) continue;
      row = (await c.query("SELECT data, ver FROM app_records WHERE kind = 'paints' AND id = $1", [pid])).rows[0];
      if (!row) continue;                          // tinta excluída: o app também não baixa
      throw forbidden('O consumo da OS precisa baixar o estoque da tinta junto. Recarregue a página e repita.');
    }
    if (!row) throw forbidden('Esta ação é permitida somente para Administradores.');
    const oldStock = Number(parseData(row.data).stockKg) || 0;
    const want = r2(oldStock + delta);             // v2.5: pode ficar negativo (falta lançar entrada)
    if (Math.abs((Number(paintPuts[pid].ch.record.stockKg) || 0) - want) > 0.011) {
      throw forbidden('Saldo de tinta diferente do consumo lançado na OS. Somente o ADM pode ajustar estoque.');
    }
  }
  changes.forEach((ch) => {
    if (ch.kind === 'movements' && ch.op === 'put' && !(ch.record.paintId in exp)) {
      throw forbidden('Movimentação de estoque sem OS correspondente.');
    }
  });
}

/* Contador de OS por ano (v2.3): guarda o MAIOR número já usado, em app_meta ('os_seq_2026').
   Só sobe: apagar OS não volta a numeração. Ano novo começa do 001 (outra chave). */
const OS_NUM_RE = /^OS-(\d{4})-(\d{1,6})$/;
async function bumpOsSeq(c, osNumber) {
  const m = OS_NUM_RE.exec(String(osNumber || '').trim());
  if (!m) return;
  await c.query(`INSERT INTO app_meta (key, n) VALUES ($1, $2)
    ON CONFLICT (key) DO UPDATE SET n = GREATEST(app_meta.n, EXCLUDED.n)`, ['os_seq_' + m[1], parseInt(m[2], 10)]);
}
async function readOsSeq(c) {
  const out = {};
  (await c.query("SELECT key, n FROM app_meta WHERE key LIKE 'os_seq_%'")).rows
    .forEach((r) => { out[String(r.key).slice(7)] = num(r.n); });
  return out;
}

/* Número da OS único. OS nova com número repetido recebe o próximo livre (resposta avisa em "patched"). */
async function ensureUniqueOsNumbers(c, changes, rows) {
  const patched = [];
  const used = new Map();                          // osNumber -> id (dentro deste envio)
  for (let i = 0; i < changes.length; i++) {
    const ch = changes[i];
    if (ch.kind !== 'orders' || ch.op !== 'put') continue;
    const n = String(ch.record.osNumber || '').trim();
    if (!n) continue;
    const other = (await c.query(
      "SELECT id FROM app_records WHERE kind = 'orders' AND data->>'osNumber' = $1 AND id <> $2 LIMIT 1", [n, ch.id])).rows[0];
    const clash = other || (used.has(n) && used.get(n) !== ch.id);
    if (clash) {
      const keepsOwnNumber = rows[i] && parseData(rows[i].data).osNumber === n;
      if (rows[i] && !keepsOwnNumber) throw new HttpError(409, `Já existe uma OS com o número ${n}.`, { conflict: true });
      if (!rows[i]) {
        const m = /^(OS-\d{4}-)/.exec(n);
        const prefix = m ? m[1] : `OS-${new Date().getFullYear()}-`;
        const all = (await c.query(
          "SELECT data->>'osNumber' AS n FROM app_records WHERE kind = 'orders' AND data->>'osNumber' LIKE $1", [prefix + '%'])).rows
          .map((r) => r.n).concat(Array.from(used.keys()));
        const seq = await readOsSeq(c);
        let max = seq[prefix.slice(3, 7)] || 0;
        all.forEach((x) => { const k = parseInt(String(x || '').slice(prefix.length), 10); if (k > max) max = k; });
        const next = prefix + String(max + 1).padStart(3, '0');
        ch.record.osNumber = next;
        changes.forEach((m2) => {
          if (m2.kind === 'movements' && m2.op === 'put' && m2.record.osNumber === n) {
            m2.record.osNumber = next;
            m2.record.notes = String(m2.record.notes || '').split(n).join(next);
            patched.push({ kind: 'movements', id: m2.id, record: m2.record });
          }
        });
        patched.push({ kind: 'orders', id: ch.id, record: ch.record, renamedFrom: n });
      }
    }
    used.set(String(ch.record.osNumber), ch.id);
  }
  return patched;
}

/* v2.4: regras de status. Mesma conta no navegador (OS.statusProblem em index.html).
   Iniciar (AGUARDANDO -> EM PRODUÇÃO) pede a retirada; concluir pede retirada e sobra pesada (0 kg vale),
   também em cada repintura. OS já concluída não é cobrada de novo. */
function orderStatusProblem(o, oldStatus) {
  const n = (v) => Number(v) || 0;
  const sobra = (dev, ok) => ok === true || n(dev) > 0;
  const st = o.status;
  const starting = st === 'EM PRODUÇÃO' && (!oldStatus || oldStatus === 'AGUARDANDO' || oldStatus === 'CANCELADO');
  if (starting && !o.paintId) return 'Esta OS está sem tinta. Escolha a tinta em "Editar" antes de iniciar, senão o estoque não baixa.';
  if (starting && n(o.qtyRetiradaKg) <= 0) {
    return 'Para iniciar a OS, lance o peso da tinta retirada.';
  }
  if (st === 'CONCLUÍDO' && oldStatus !== 'CONCLUÍDO') {
    if (n(o.qtyRetiradaKg) <= 0) return 'Para concluir a OS, lance o peso da tinta retirada.';
    if (!sobra(o.qtyDevolvidaKg, o.sobraOk)) return 'Para concluir a OS, pese a sobra (ou marque que não sobrou nada).';
    const reps = o.repintura ? (o.repintura2 ? [1, 2] : [1]) : [];
    for (const i of reps) {
      if (n(o[`rep${i}RetKg`]) <= 0) return `Para concluir a OS, lance a retirada da ${i}ª repintura.`;
      if (!sobra(o[`rep${i}DevKg`], o[`rep${i}SobraOk`])) return `Para concluir a OS, pese a sobra da ${i}ª repintura (ou marque que não sobrou nada).`;
    }
  }
  return '';
}

/* Autor gravado pelo SERVIDOR (o nome enviado pelo navegador é ignorado).
   Movimentação: "user" = quem está logado ao criar. OS: createdBy fica com quem criou; updatedBy = último que salvou. */
function stampAuthor(user, kind, rec, row) {
  const who = String(user.name || user.username || '').slice(0, 120);
  if (kind === 'movements') {
    rec.user = row ? String(parseData(row.data).user || who) : who;
  } else if (kind === 'orders') {
    const old = row ? parseData(row.data) : null;
    rec.createdBy = old ? String(old.createdBy || '') : who;
    rec.updatedBy = who;
    // retiradas: as que já existiam mantêm o autor; as novas levam o nome de quem está logado
    ['retiradas', 'rep1Retiradas', 'rep2Retiradas'].forEach((k) => {
      if (!Array.isArray(rec[k])) return;
      const prev = old && Array.isArray(old[k]) ? old[k].slice() : [];
      rec[k].forEach((e) => {
        const j = prev.findIndex((p) => Number(p.kg) === e.kg && String(p.at || '') === e.at);
        if (j >= 0) { e.by = String(prev[j].by || ''); if (prev[j].legacy) e.legacy = true; else delete e.legacy; prev.splice(j, 1); }
        else { e.by = e.legacy ? '' : who; }
      });
    });
  }
}

async function saveChanges(user, changes) {
  if (!Array.isArray(changes) || !changes.length) return { rev: await currentRev(getDb()), vers: [] };
  if (changes.length > MAX_CHANGES) throw bad('Alterações demais de uma vez.');
  changes.forEach(validateChange);
  return withTx(async (c) => {
    // Trava global de escrita (todos pegam esta linha primeiro => sem deadlock, sem perda de atualização)
    const r = await c.query(`UPDATE app_meta SET n = n + 1 WHERE key = 'rev' RETURNING n`);
    const rev = num(r.rows[0].n);
    const rows = [];
    for (let i = 0; i < changes.length; i++) {
      const ch = changes[i];
      const sel = await c.query('SELECT data, ver FROM app_records WHERE kind = $1 AND id = $2 FOR UPDATE', [ch.kind, ch.id]);
      const row = sel.rows[0];
      checkPermission(user, ch, row);
      const clientVer = Number(ch.ver) || 0;
      if (row && num(row.ver) !== clientVer) throw new HttpError(409, 'Este registro foi alterado por outra pessoa.', { conflict: true });
      if (!row && ch.op === 'put' && clientVer !== 0) throw new HttpError(409, 'Este registro foi removido por outra pessoa.', { conflict: true });
      rows.push(row);
      if (ch.kind === 'orders' && ch.op === 'put') {
        const prob = orderStatusProblem(ch.record, row ? parseData(row.data).status : '');
        if (prob) throw bad(prob);
      }
    }
    if (user.role !== 'admin') await checkOperatorStock(c, changes, rows);
    const patched = await ensureUniqueOsNumbers(c, changes, rows);
    const vers = [];
    for (let i = 0; i < changes.length; i++) {
      const ch = changes[i];
      const row = rows[i];
      if (ch.op === 'del') {
        if (row) await c.query('DELETE FROM app_records WHERE kind = $1 AND id = $2', [ch.kind, ch.id]);
        vers.push({ kind: ch.kind, id: ch.id, ver: 0 });
        continue;
      }
      const rec = ch.record;
      stampAuthor(user, ch.kind, rec, row);
      if (ch.kind === 'orders') await bumpOsSeq(c, rec.osNumber);
      if (!row) {
        await c.query('INSERT INTO app_records (kind, id, data, ver, ord) VALUES ($1, $2, $3::jsonb, 1, $4)',
          [ch.kind, ch.id, JSON.stringify(rec), rev * 1000 + i]);
        vers.push({ kind: ch.kind, id: ch.id, ver: 1 });
      } else {
        await c.query('UPDATE app_records SET data = $3::jsonb, ver = ver + 1, updated_at = now() WHERE kind = $1 AND id = $2',
          [ch.kind, ch.id, JSON.stringify(rec)]);
        vers.push({ kind: ch.kind, id: ch.id, ver: num(row.ver) + 1 });
      }
    }
    return { rev, vers, patched };
  });
}

// Importação de backup (somente ADM): substitui os dados do sistema; usuários NÃO são alterados.
async function importBackup(user, payload) {
  if (user.role !== 'admin') throw forbidden('Apenas Administradores podem restaurar backup.');
  if (!payload || typeof payload !== 'object') throw bad('Arquivo de backup inválido.');
  const lists = {};
  ['paints', 'movements', 'clients', 'orders'].forEach((k) => {
    if (payload[k] != null && !Array.isArray(payload[k])) throw bad('Arquivo de backup inválido.');
    lists[k] = (payload[k] || []).filter((x) => x && typeof x === 'object');
  });
  if (!lists.paints.length && !lists.orders.length && !lists.clients.length) throw bad('O arquivo não contém dados para importar.');
  return withTx(async (c) => {
    const r = await c.query(`UPDATE app_meta SET n = n + 1 WHERE key = 'rev' RETURNING n`);
    const rev = num(r.rows[0].n);
    await c.query('DELETE FROM app_records');
    let n = 0;
    const seen = new Set();
    for (const kind of ['paints', 'movements', 'clients', 'orders']) {
      const arr = lists[kind].slice();
      if (DESC_KINDS.includes(kind)) arr.reverse();   // o mais novo recebe o maior "ord"
      for (const item of arr) {
        let id = String(item.id || '').slice(0, 80);
        if (!ID_RE.test(id) || seen.has(kind + '|' + id)) id = kind.slice(0, 3) + '-imp-' + crypto.randomBytes(5).toString('hex');
        seen.add(kind + '|' + id);
        const rec = Object.assign(sanitizeRecord(kind, item), { id });
        await c.query('INSERT INTO app_records (kind, id, data, ver, ord) VALUES ($1, $2, $3::jsonb, 1, $4)',
          [kind, id, JSON.stringify(rec), rev * 100000 + (n++)]);
        if (kind === 'orders') await bumpOsSeq(c, rec.osNumber);
      }
    }
    if (payload.company && typeof payload.company === 'object' && !Array.isArray(payload.company)) {
      const co = Object.assign(sanitizeRecord('company', payload.company), { id: 'main' });
      await c.query('INSERT INTO app_records (kind, id, data, ver, ord) VALUES ($1, $2, $3::jsonb, 1, $4)',
        ['company', 'main', JSON.stringify(co), rev * 100000 + (n++)]);
    }
    return { rev, count: n };
  });
}

/* ------------------------------ Usuários --------------------------- */
const newId = () => 'usr-' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');

function cleanUserInput({ name, username, role, password }) {
  name = String(name || '').trim().slice(0, 80);
  username = String(username || '').trim().toLowerCase();
  if (!name || !username) throw bad('Informe nome e usuário.');
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw bad('Usuário: mínimo 3 caracteres, só letras minúsculas, números, ponto, traço ou _.');
  const err = validateNewPassword(password);
  if (err) throw bad(err);
  return { name, username, role: role === 'admin' ? 'admin' : 'operador', password };
}

async function setupFirstAdmin(ctx) {
  const u = cleanUserInput({ ...ctx.body, role: 'admin' });
  const hash = await hashPassword(u.password);
  const user = await withTx(async (c) => {
    await c.query('LOCK TABLE app_users IN EXCLUSIVE MODE');
    const cnt = await c.query('SELECT count(*)::int AS n FROM app_users');
    if (num(cnt.rows[0].n) > 0) throw new HttpError(409, 'O sistema já foi configurado. Faça login.');
    const id = newId();
    await c.query('INSERT INTO app_users (id, username, name, role, pass_hash, must_change) VALUES ($1,$2,$3,$4,$5,false)',
      [id, u.username, u.name, 'admin', hash]);
    return { id, username: u.username, name: u.name, role: 'admin', pass_hash: hash, must_change: false };
  });
  return { user, remember: true };
}

async function login(ctx) {
  const username = String(ctx.body.username || '').trim().toLowerCase();
  const password = String(ctx.body.password || '');
  const db = getDb();
  const f = (await db.query('SELECT cnt, until_ts FROM app_login_fails WHERE k = $1', [username])).rows[0];
  if (f && num(f.until_ts) > Date.now()) {
    const s = Math.ceil((num(f.until_ts) - Date.now()) / 1000);
    throw new HttpError(429, `Muitas tentativas erradas. Aguarde ${s}s e tente de novo.`);
  }
  const u = (await db.query('SELECT * FROM app_users WHERE username = $1', [username])).rows[0];
  const ok = u ? await verifyPassword(password, u.pass_hash) : (await scryptAsync('x', Buffer.alloc(16)), false);
  if (!ok) {
    // 5 erros => 30 s de espera; cada erro seguinte dobra a espera (máx. 15 min). Zera ao acertar.
    const cnt = (f ? Number(f.cnt) : 0) + 1;
    const waitMs = cnt >= 5 ? Math.min(15 * 60000, 30000 * Math.pow(2, cnt - 5)) : 0;
    await db.query(`INSERT INTO app_login_fails (k, cnt, until_ts) VALUES ($1,$2,$3)
      ON CONFLICT (k) DO UPDATE SET cnt = EXCLUDED.cnt, until_ts = EXCLUDED.until_ts`,
      [username.slice(0, 60), cnt, waitMs ? Date.now() + waitMs : 0]);
    throw new HttpError(401, 'Usuário ou senha incorretos.');
  }
  await db.query('DELETE FROM app_login_fails WHERE k = $1', [username]);
  return { user: u, remember: ctx.body.remember !== false };
}

/* ------------------------------ Rotas ------------------------------ */
const ok = (body, headers) => ({ status: 200, body, headers: headers || {} });

async function route(name, ctx) {
  ctx.headers = ctx.headers || {};
  ctx.body = ctx.body || {};
  ctx.query = ctx.query || {};
  await ensureSchema();
  const db = getDb();
  const secure = isSecure(ctx);
  let action = ctx.query.action || ctx.body.action || '';
  // Gestão de usuários também pode ser chamada pela função "data" (action "user_add", "user_reset", "user_delete"),
  // assim o sistema não depende de existir um arquivo api/users.js separado.
  if (name === 'data' && ctx.method === 'POST' && /^user_/.test(String(ctx.body.action || ''))) {
    name = 'users';
    action = String(ctx.body.action).slice(5);
  }

  if (name === 'auth') {
    if (ctx.method === 'GET') {
      const cnt = (await db.query('SELECT count(*)::int AS n FROM app_users')).rows[0];
      const user = await userFromReq(ctx);
      return ok({ setupNeeded: num(cnt.n) === 0, user: user ? pubUser(user) : null });
    }
    if (ctx.method !== 'POST') throw new HttpError(405, 'Método não permitido.');
    if (action === 'login' || action === 'setup') {
      const { user, remember } = action === 'login' ? await login(ctx) : await setupFirstAdmin(ctx);
      return ok({ user: pubUser(user) }, { 'Set-Cookie': cookieHeader(makeToken(user, remember), remember, secure) });
    }
    if (action === 'logout') return ok({ ok: true }, { 'Set-Cookie': clearCookie(secure) });
    if (action === 'password') {
      const me = await requireUser(ctx);
      const { current, next } = ctx.body;
      if (!(await verifyPassword(String(current || ''), me.pass_hash))) throw new HttpError(400, 'Senha atual incorreta.');
      if (String(current) === String(next)) throw bad('A nova senha deve ser diferente da atual.');
      const err = validateNewPassword(next); if (err) throw bad(err);
      const hash = await hashPassword(next);
      await db.query('UPDATE app_users SET pass_hash = $2, must_change = false WHERE id = $1', [me.id, hash]);
      const upd = Object.assign({}, me, { pass_hash: hash, must_change: false });
      return ok({ ok: true, user: pubUser(upd) }, { 'Set-Cookie': cookieHeader(makeToken(upd, true), true, secure) });
    }
    throw bad('Ação inválida.');
  }

  if (name === 'data') {
    const me = await requireUser(ctx);
    if (ctx.method === 'GET') {
      if (action === 'rev') return ok({ rev: await currentRev(db), user: pubUser(me) });
      return ok(await snapshot(me));
    }
    if (ctx.method !== 'POST') throw new HttpError(405, 'Método não permitido.');
    if (action === 'save') return ok(await saveChanges(me, ctx.body.changes));
    if (action === 'import') return ok(await importBackup(me, ctx.body.backup));
    if (action === 'os_seq') {
      if (me.role !== 'admin') throw forbidden('Apenas Administradores podem mudar a numeração das OS.');
      const year = parseInt(ctx.body.year, 10);
      const next = parseInt(ctx.body.next, 10);
      if (!(year >= 2000 && year <= 2100) || !(next >= 1 && next <= 999999)) throw bad('Número inválido.');
      await withTx(async (c) => {
        await c.query(`INSERT INTO app_meta (key, n) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET n = EXCLUDED.n`, ['os_seq_' + year, next - 1]);
        await c.query(`UPDATE app_meta SET n = n + 1 WHERE key = 'rev'`);
      });
      return ok({ ok: true, osSeq: await readOsSeq(db) });
    }
    throw bad('Ação inválida.');
  }

  if (name === 'users') {
    const me = await requireUser(ctx);
    if (ctx.method !== 'POST') throw new HttpError(405, 'Método não permitido.');
    if (me.role !== 'admin') throw forbidden('Apenas Administradores.');
    if (action === 'add') {
      const u = cleanUserInput(ctx.body);
      const hash = await hashPassword(u.password);
      try {
        await db.query('INSERT INTO app_users (id, username, name, role, pass_hash, must_change) VALUES ($1,$2,$3,$4,$5,true)',
          [newId(), u.username, u.name, u.role, hash]);
      } catch (e) {
        if (e && (e.code === '23505' || /duplicate key|unique/i.test(String(e.message)))) throw new HttpError(409, 'Esse usuário já existe.');
        throw e;
      }
      await db.query(`UPDATE app_meta SET n = n + 1 WHERE key = 'rev'`);
      return ok({ ok: true });
    }
    if (action === 'reset') {
      const err = validateNewPassword(ctx.body.password); if (err) throw bad(err);
      const hash = await hashPassword(ctx.body.password);
      const r = await db.query('UPDATE app_users SET pass_hash = $2, must_change = true WHERE id = $1 RETURNING id', [String(ctx.body.id || ''), hash]);
      if (!r.rows.length) throw new HttpError(404, 'Usuário não encontrado.');
      return ok({ ok: true });
    }
    if (action === 'delete') {
      const id = String(ctx.body.id || '');
      if (id === me.id) throw bad('Você não pode excluir o próprio usuário.');
      await withTx(async (c) => {
        await c.query('LOCK TABLE app_users IN EXCLUSIVE MODE');
        const t = (await c.query('SELECT role FROM app_users WHERE id = $1', [id])).rows[0];
        if (!t) throw new HttpError(404, 'Usuário não encontrado.');
        if (t.role === 'admin') {
          const n = (await c.query(`SELECT count(*)::int AS n FROM app_users WHERE role = 'admin'`)).rows[0].n;
          if (num(n) <= 1) throw bad('Precisa existir pelo menos um Administrador.');
        }
        await c.query('DELETE FROM app_users WHERE id = $1', [id]);
      });
      await db.query(`UPDATE app_meta SET n = n + 1 WHERE key = 'rev'`);
      return ok({ ok: true });
    }
    throw bad('Ação inválida.');
  }
  throw new HttpError(404, 'Rota não encontrada.');
}

// Camada comum: trata erros e formata resposta
async function handle(name, ctx) {
  try {
    const m = ctx.method;
    if (m === 'POST') {
      const ct = String((ctx.headers || {})['content-type'] || '');
      if (!/application\/json/i.test(ct)) throw bad('Requisição inválida.');
    }
    return await route(name, ctx);
  } catch (e) {
    if (e instanceof HttpError) return { status: e.status, body: Object.assign({ error: e.message }, e.extra), headers: {} };
    console.error('[api]', name, e);
    if (e && e.code === 'NO_DB') return { status: 503, body: { error: e.message, code: 'NO_DB' }, headers: {} };
    return { status: 500, body: { error: 'Erro interno no servidor. Tente novamente.' }, headers: {} };
  }
}

module.exports = { handle, _resetSchemaCache, hashPassword, verifyPassword, sanitizeRecord, orderConsumption, orderStatusProblem };
