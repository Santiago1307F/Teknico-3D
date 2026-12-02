// Servidor de la PWA de presupuestos 3D.
// Node >= 22.13 (usa node:sqlite, sin dependencias nativas) + Express.
import express from 'express';
import { DatabaseSync, backup as sqliteBackup } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { calcQuote, num, int } from './public/js/calc.js';
import { setupBusinessSchema, registerBusiness, todayAR } from './lib/business.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const APP_PASSWORD = process.env.APP_PASSWORD || '';
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
fs.mkdirSync(BACKUP_DIR, { recursive: true });

// ---------------------------------------------------------------- Base de datos
const DB_FILE = path.join(DATA_DIR, 'presupuestos.db');
const db = new DatabaseSync(DB_FILE);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS materials (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT '',
    brand TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '',
    price_per_kg REAL NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS quotes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number INTEGER NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'pendiente',
    client_name TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    total REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    data TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_quotes_created ON quotes(created_at);
  CREATE INDEX IF NOT EXISTS idx_quotes_status ON quotes(status);
`);
setupBusinessSchema(db);

const STATUSES = ['pendiente', 'aceptado', 'rechazado'];

// Logo de la marca incluido con la app (se usa mientras no se cambie desde Ajustes).
const BRAND_LOGO_FILE = path.join(__dirname, 'public', 'brand', 'logo.png');
const BRAND_LOGO = fs.existsSync(BRAND_LOGO_FILE)
  ? 'data:image/png;base64,' + fs.readFileSync(BRAND_LOGO_FILE).toString('base64')
  : null;

const DEFAULT_SETTINGS = {
  business: {
    name: 'Teknico 3D',
    tagline: 'Impresión 3D a medida',
    logo: BRAND_LOGO,
    owner: '',
    phone: '',
    email: '',
    address: '',
    website: '',
    instagram: '',
    taxId: '',
  },
  currency: 'ARS',
  costs: {
    defaultFilamentPrice: 25000,
    kwhPrice: 180,
    printerWatts: 150,
    wearPerHour: 250,
    laborPerHour: 6000,
    failurePct: 10,
    extrasPerUnit: 0,
  },
  pricing: { marginPct: 100, rounding: 100 },
  quote: {
    validityDays: 15,
    fabricationTime: '5 a 7 días hábiles',
    conditions:
      'Forma de pago: 50% de seña para iniciar la producción y saldo contra entrega.\n' +
      'Medios de pago: transferencia bancaria, Mercado Pago o efectivo.\n' +
      'Los colores pueden presentar leves variaciones según el lote de filamento.\n' +
      'El envío no está incluido salvo que se indique lo contrario.',
    footer: '¡Gracias por su confianza!',
  },
};

const getKV = db.prepare('SELECT value FROM kv WHERE key = ?');
const setKV = db.prepare(
  'INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
);

function deepMerge(base, extra) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return extra ?? base;
  const out = { ...base };
  for (const k of Object.keys(extra || {})) {
    out[k] = k in base && typeof base[k] === 'object' && base[k] !== null && !Array.isArray(base[k])
      ? deepMerge(base[k], extra[k])
      : extra[k];
  }
  return out;
}

function getSettings() {
  const row = getKV.get('settings');
  const saved = row ? JSON.parse(row.value) : {};
  return deepMerge(DEFAULT_SETTINGS, saved);
}

function getNextNumber() {
  const row = getKV.get('nextNumber');
  if (row) return int(row.value, 1);
  const max = db.prepare('SELECT MAX(number) AS m FROM quotes').get().m || 0;
  return max + 1;
}

/** Limpia la configuración recibida del cliente (tipos y rangos). */
function sanitizeSettings(input) {
  const s = deepMerge(DEFAULT_SETTINGS, input || {});
  const str = (v, max = 500) => String(v ?? '').slice(0, max);
  const b = s.business;
  for (const k of ['name', 'tagline', 'owner', 'phone', 'email', 'address', 'website', 'instagram', 'taxId']) {
    b[k] = str(b[k], 200);
  }
  if (b.logo && !/^data:image\/(png|jpeg|webp);base64,/.test(b.logo)) b.logo = null;
  if (b.logo && b.logo.length > 3_000_000) b.logo = null;
  s.currency = ['ARS', 'USD'].includes(s.currency) ? s.currency : 'ARS';
  for (const k of Object.keys(DEFAULT_SETTINGS.costs)) s.costs[k] = num(s.costs[k], { max: 1e9 });
  s.costs.failurePct = Math.min(s.costs.failurePct, 1000);
  s.pricing.marginPct = num(s.pricing.marginPct, { max: 10000 });
  s.pricing.rounding = [0, 1, 10, 50, 100, 500, 1000].includes(Number(s.pricing.rounding))
    ? Number(s.pricing.rounding) : 0;
  s.quote.validityDays = int(s.quote.validityDays, 1, 365);
  s.quote.fabricationTime = str(s.quote.fabricationTime, 200);
  s.quote.conditions = str(s.quote.conditions, 4000);
  s.quote.footer = str(s.quote.footer, 300);
  return s;
}

const STR = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const isImage = (v) => typeof v === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(v) && v.length < 4_000_000;

/** Valida y normaliza un presupuesto. Devuelve { quote } o { error }. */
function sanitizeQuote(input, settings) {
  const q = input || {};
  const client = q.client || {};
  const out = {
    client: {
      name: STR(client.name, 120),
      phone: STR(client.phone, 40),
      email: STR(client.email, 120),
      company: STR(client.company, 120),
    },
    items: [],
    discount: {
      type: q.discount?.type === 'amount' ? 'amount' : 'percent',
      value: num(q.discount?.value, { max: q.discount?.type === 'amount' ? 1e12 : 100 }),
    },
    fabricationTime: STR(q.fabricationTime ?? settings.quote.fabricationTime, 200),
    validityDays: int(q.validityDays ?? settings.quote.validityDays, 1, 365),
    conditions: STR(q.conditions ?? settings.quote.conditions, 4000),
    notes: STR(q.notes, 2000),
    currency: ['ARS', 'USD'].includes(q.currency) ? q.currency : settings.currency,
  };
  if (!out.client.name) return { error: 'El nombre del cliente es obligatorio.' };
  if (!out.client.phone) return { error: 'El teléfono del cliente es obligatorio.' };
  if (out.client.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.client.email)) {
    return { error: 'El correo electrónico del cliente no es válido.' };
  }
  const items = Array.isArray(q.items) ? q.items.slice(0, 50) : [];
  if (!items.length) return { error: 'El presupuesto debe tener al menos un producto.' };
  for (const [i, it] of items.entries()) {
    const c = it.costs || {};
    const item = {
      name: STR(it.name, 150),
      description: STR(it.description, 1500),
      photo: isImage(it.photo) ? it.photo : null,
      qty: int(it.qty, 1, 1e6),
      materialId: it.materialId ? int(it.materialId) : null,
      materialName: STR(it.materialName, 80),
      color: STR(it.color, 60),
      grams: num(it.grams, { max: 1e7 }),
      printHours: num(it.printHours, { max: 10000 }),
      printMinutes: num(it.printMinutes, { max: 59 }),
      laborHours: num(it.laborHours, { max: 10000 }),
      laborMinutes: num(it.laborMinutes, { max: 59 }),
      costs: {
        pricePerKg: num(c.pricePerKg, { max: 1e9 }),
        kwhPrice: num(c.kwhPrice, { max: 1e9 }),
        printerWatts: num(c.printerWatts, { max: 1e6 }),
        wearPerHour: num(c.wearPerHour, { max: 1e9 }),
        laborPerHour: num(c.laborPerHour, { max: 1e9 }),
        failurePct: num(c.failurePct, { max: 1000 }),
        extras: num(c.extras, { max: 1e12 }),
        marginPct: num(c.marginPct, { max: 10000 }),
      },
      useManualPrice: !!it.useManualPrice,
      manualPrice: it.useManualPrice ? num(it.manualPrice, { max: 1e12 }) : null,
    };
    if (!item.name) return { error: `El producto ${i + 1} no tiene nombre.` };
    if (item.qty < 1) return { error: `La cantidad del producto «${item.name}» debe ser al menos 1.` };
    if (item.useManualPrice && !(item.manualPrice > 0)) {
      return { error: `Ingresá un precio manual mayor a 0 para «${item.name}».` };
    }
    out.items.push(item);
  }
  out.totals = calcQuote(out, settings);
  return { quote: out };
}

const nowISO = () => new Date().toISOString();

function rowToQuote(row, { full = true } = {}) {
  const base = {
    id: row.id,
    number: row.number,
    status: row.status,
    clientName: row.client_name,
    title: row.title,
    total: row.total,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (!full) return base;
  return { ...base, ...JSON.parse(row.data) };
}

function rowToMaterial(r) {
  return {
    id: r.id, name: r.name, type: r.type, brand: r.brand, color: r.color,
    pricePerKg: r.price_per_kg, notes: r.notes, updatedAt: r.updated_at,
  };
}

// Transacción con soporte de anidamiento: las internas se suman a la externa.
let txDepth = 0;
function tx(fn) {
  if (txDepth > 0) {
    txDepth++;
    try { return fn(); } finally { txDepth--; }
  }
  db.exec('BEGIN IMMEDIATE');
  txDepth = 1;
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    txDepth = 0;
  }
}

// Materiales iniciales la primera vez
if (!db.prepare('SELECT COUNT(*) AS n FROM materials').get().n && !getKV.get('seeded')) {
  const ins = db.prepare(
    'INSERT INTO materials (name, type, brand, color, price_per_kg, notes, updated_at) VALUES (?,?,?,?,?,?,?)'
  );
  for (const [n, t, p] of [['PLA', 'PLA', 22000], ['PETG', 'PETG', 26000], ['ABS', 'ABS', 25000], ['TPU', 'TPU', 38000]]) {
    ins.run(n, t, '', '', p, '', nowISO());
  }
  setKV.run('seeded', '1');
}

// ---------------------------------------------------------------- Autenticación
let secret = process.env.SESSION_SECRET || getKV.get('secret')?.value;
if (!secret) {
  secret = crypto.randomBytes(32).toString('hex');
  setKV.run('secret', secret);
}
const sign = (payload) => crypto.createHmac('sha256', secret).update(payload).digest('base64url');
function makeToken() {
  const exp = Date.now() + 1000 * 60 * 60 * 24 * 180; // 180 días
  const payload = `${exp}.${crypto.randomBytes(8).toString('hex')}`;
  return `${payload}.${sign(payload)}`;
}
function validToken(token) {
  if (!token) return false;
  const i = token.lastIndexOf('.');
  if (i < 0) return false;
  const payload = token.slice(0, i);
  const sig = Buffer.from(token.slice(i + 1));
  const expected = Buffer.from(sign(payload));
  if (sig.length !== expected.length || !crypto.timingSafeEqual(sig, expected)) return false;
  return Number(payload.split('.')[0]) > Date.now();
}
const loginAttempts = new Map();

// ---------------------------------------------------------------- App
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '25mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

const api = express.Router();

api.get('/auth/status', (req, res) => {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  res.json({ required: !!APP_PASSWORD, ok: !APP_PASSWORD || validToken(token) });
});

api.post('/auth/login', (req, res) => {
  if (!APP_PASSWORD) return res.json({ token: 'open' });
  const ip = req.ip;
  const a = loginAttempts.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - a.t > 15 * 60 * 1000) { a.n = 0; a.t = Date.now(); }
  if (a.n >= 10) return res.status(429).json({ error: 'Demasiados intentos. Probá de nuevo en unos minutos.' });
  const given = Buffer.from(String(req.body?.password ?? ''));
  const real = Buffer.from(APP_PASSWORD);
  const ok = given.length === real.length && crypto.timingSafeEqual(given, real);
  if (!ok) {
    a.n++; loginAttempts.set(ip, a);
    return res.status(401).json({ error: 'Contraseña incorrecta.' });
  }
  loginAttempts.delete(ip);
  res.json({ token: makeToken() });
});

api.use((req, res, next) => {
  if (!APP_PASSWORD) return next();
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  if (validToken(token)) return next();
  res.status(401).json({ error: 'Sesión vencida. Ingresá nuevamente.' });
});

// --- Configuración
api.get('/settings', (req, res) => {
  res.json({ ...getSettings(), nextNumber: getNextNumber() });
});
api.put('/settings', (req, res) => {
  const { nextNumber, ...rest } = req.body || {};
  const s = sanitizeSettings(rest);
  tx(() => {
    setKV.run('settings', JSON.stringify(s));
    if (nextNumber != null) {
      const n = int(nextNumber, 1);
      const max = db.prepare('SELECT MAX(number) AS m FROM quotes').get().m || 0;
      if (n <= max) {
        const err = new Error(`El próximo número debe ser mayor a ${max} (último presupuesto emitido).`);
        err.status = 400;
        throw err;
      }
      setKV.run('nextNumber', String(n));
    }
  });
  res.json({ ...getSettings(), nextNumber: getNextNumber() });
});

// --- Materiales
api.get('/materials', (req, res) => {
  res.json(db.prepare('SELECT * FROM materials ORDER BY name COLLATE NOCASE').all().map(rowToMaterial));
});
function materialFromBody(b) {
  const m = {
    name: STR(b?.name, 80),
    type: STR(b?.type, 40),
    brand: STR(b?.brand, 80),
    color: STR(b?.color, 60),
    pricePerKg: num(b?.pricePerKg, { max: 1e9 }),
    notes: STR(b?.notes, 500),
  };
  if (!m.name) return { error: 'El material necesita un nombre.' };
  if (!(m.pricePerKg > 0)) return { error: 'El precio por kilogramo debe ser mayor a 0.' };
  return { m };
}
api.post('/materials', (req, res) => {
  const { m, error } = materialFromBody(req.body);
  if (error) return res.status(400).json({ error });
  const r = db.prepare(
    'INSERT INTO materials (name, type, brand, color, price_per_kg, notes, updated_at) VALUES (?,?,?,?,?,?,?)'
  ).run(m.name, m.type, m.brand, m.color, m.pricePerKg, m.notes, nowISO());
  res.status(201).json(rowToMaterial(db.prepare('SELECT * FROM materials WHERE id = ?').get(r.lastInsertRowid)));
});
api.put('/materials/:id', (req, res) => {
  const { m, error } = materialFromBody(req.body);
  if (error) return res.status(400).json({ error });
  const r = db.prepare(
    'UPDATE materials SET name=?, type=?, brand=?, color=?, price_per_kg=?, notes=?, updated_at=? WHERE id=?'
  ).run(m.name, m.type, m.brand, m.color, m.pricePerKg, m.notes, nowISO(), int(req.params.id));
  if (!r.changes) return res.status(404).json({ error: 'Material no encontrado.' });
  res.json(rowToMaterial(db.prepare('SELECT * FROM materials WHERE id = ?').get(int(req.params.id))));
});
api.delete('/materials/:id', (req, res) => {
  db.prepare('DELETE FROM materials WHERE id = ?').run(int(req.params.id));
  res.json({ ok: true });
});

// --- Presupuestos
api.get('/quotes', (req, res) => {
  const where = [];
  const params = [];
  if (STATUSES.includes(req.query.status)) { where.push('status = ?'); params.push(req.query.status); }
  const q = STR(req.query.q, 100);
  if (q) {
    where.push('(client_name LIKE ? OR title LIKE ? OR CAST(number AS TEXT) LIKE ? OR data LIKE ?)');
    const like = `%${q.replace(/[%_]/g, '')}%`;
    params.push(like, like, like, like);
  }
  const limit = int(req.query.limit || 500, 1, 2000);
  const rows = db.prepare(
    `SELECT id, number, status, client_name, title, total, created_at, updated_at FROM quotes
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY number DESC LIMIT ${limit}`
  ).all(...params);
  res.json(rows.map((r) => rowToQuote(r, { full: false })));
});

api.get('/quotes/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM quotes WHERE id = ?').get(int(req.params.id));
  if (!row) return res.status(404).json({ error: 'Presupuesto no encontrado.' });
  const order = db.prepare('SELECT id, number FROM orders WHERE quote_id = ?').get(row.id);
  res.json({ ...rowToQuote(row), order: order || null });
});

function insertQuote(quote, status = 'pendiente') {
  return tx(() => {
    const number = getNextNumber();
    const now = nowISO();
    const title = quote.items.map((i) => i.name).join(', ').slice(0, 200);
    const r = db.prepare(
      `INSERT INTO quotes (number, status, client_name, title, total, created_at, updated_at, data)
       VALUES (?,?,?,?,?,?,?,?)`
    ).run(number, status, quote.client.name, title, quote.totals.total, now, now, JSON.stringify(quote));
    setKV.run('nextNumber', String(number + 1));
    return r.lastInsertRowid;
  });
}

api.post('/quotes', (req, res) => {
  const { quote, error } = sanitizeQuote(req.body, getSettings());
  if (error) return res.status(400).json({ error });
  const id = insertQuote(quote);
  res.status(201).json(rowToQuote(db.prepare('SELECT * FROM quotes WHERE id = ?').get(id)));
});

api.put('/quotes/:id', (req, res) => {
  const id = int(req.params.id);
  const existing = db.prepare('SELECT * FROM quotes WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Presupuesto no encontrado.' });
  const { quote, error } = sanitizeQuote(req.body, getSettings());
  if (error) return res.status(400).json({ error });
  const title = quote.items.map((i) => i.name).join(', ').slice(0, 200);
  db.prepare(
    'UPDATE quotes SET client_name=?, title=?, total=?, updated_at=?, data=? WHERE id=?'
  ).run(quote.client.name, title, quote.totals.total, nowISO(), JSON.stringify(quote), id);
  res.json(rowToQuote(db.prepare('SELECT * FROM quotes WHERE id = ?').get(id)));
});

api.patch('/quotes/:id/status', (req, res) => {
  const status = req.body?.status;
  if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Estado inválido.' });
  const id = int(req.params.id);
  // El cambio de estado y la creación del pedido van juntos: o se hacen los dos o ninguno.
  const order = tx(() => {
    const r = db.prepare('UPDATE quotes SET status=?, updated_at=? WHERE id=?').run(status, nowISO(), id);
    if (!r.changes) return undefined;
    // Al aceptarse, el presupuesto pasa automáticamente a pedido "en cola".
    return status === 'aceptado' ? biz.ensureOrderForQuote(id) : null;
  });
  if (order === undefined) return res.status(404).json({ error: 'Presupuesto no encontrado.' });
  const linked = db.prepare('SELECT id, number FROM orders WHERE quote_id = ?').get(id);
  res.json({
    ...rowToQuote(db.prepare('SELECT * FROM quotes WHERE id = ?').get(id)),
    order: linked || null,
    orderCreated: !!order?.created,
  });
});

api.post('/quotes/:id/duplicate', (req, res) => {
  const row = db.prepare('SELECT * FROM quotes WHERE id = ?').get(int(req.params.id));
  if (!row) return res.status(404).json({ error: 'Presupuesto no encontrado.' });
  const { quote, error } = sanitizeQuote(JSON.parse(row.data), getSettings());
  if (error) return res.status(400).json({ error });
  const id = insertQuote(quote);
  res.status(201).json(rowToQuote(db.prepare('SELECT * FROM quotes WHERE id = ?').get(id)));
});

api.delete('/quotes/:id', (req, res) => {
  db.prepare('DELETE FROM quotes WHERE id = ?').run(int(req.params.id));
  res.json({ ok: true });
});

// --- Pedidos y finanzas
const biz = registerBusiness(api, { db, tx, getKV, setKV, nowISO, calcQuote, getSettings });
{
  const n = tx(() => biz.backfillAcceptedQuotes());
  if (n) console.log(`Se crearon ${n} pedido(s) en cola a partir de presupuestos ya aceptados.`);
}

// --- Panel
api.get('/stats', (req, res) => {
  const now = new Date();
  // Mes calendario en hora de Argentina (UTC-3)
  const ar = new Date(now.getTime() - 3 * 3600 * 1000);
  const start = new Date(Date.UTC(ar.getUTCFullYear(), ar.getUTCMonth(), 1, 3)).toISOString();
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const r of db.prepare('SELECT status, COUNT(*) AS n FROM quotes GROUP BY status').all()) byStatus[r.status] = r.n;
  const month = db.prepare(
    `SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS total,
            COALESCE(SUM(CASE WHEN status='aceptado' THEN total ELSE 0 END),0) AS accepted
     FROM quotes WHERE created_at >= ?`
  ).get(start);
  const recent = db.prepare(
    'SELECT id, number, status, client_name, title, total, created_at, updated_at FROM quotes ORDER BY number DESC LIMIT 5'
  ).all().map((r) => rowToQuote(r, { full: false }));
  const fin = biz.financeSummary(todayAR().slice(0, 7));
  res.json({
    pending: byStatus.pendiente, accepted: byStatus.aceptado, rejected: byStatus.rechazado,
    monthCount: month.n, monthTotal: month.total, monthAccepted: month.accepted, recent,
    ...biz.dashboard(),
    receivable: fin.receivable, monthIncome: fin.income, monthExpenses: fin.expenses, monthResult: fin.result,
  });
});

// --- Copias de seguridad
api.get('/backup', (req, res) => {
  const dump = {
    app: 'presupuestos-3d', version: 1, exportedAt: nowISO(),
    settings: getSettings(), nextNumber: getNextNumber(),
    materials: db.prepare('SELECT * FROM materials').all().map(rowToMaterial),
    quotes: db.prepare('SELECT * FROM quotes ORDER BY number').all().map((r) => rowToQuote(r)),
    ...biz.dump(),
  };
  const fname = `presupuestos-backup-${nowISO().slice(0, 10)}.json`;
  res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
  res.json(dump);
});

api.post('/restore', (req, res) => {
  const d = req.body;
  if (!d || d.app !== 'presupuestos-3d' || !Array.isArray(d.quotes) || !Array.isArray(d.materials)) {
    return res.status(400).json({ error: 'El archivo no es una copia de seguridad válida.' });
  }
  snapshot('pre-restauracion');
  const settings = sanitizeSettings(d.settings);
  tx(() => {
    db.exec('DELETE FROM quotes; DELETE FROM materials;');
    setKV.run('settings', JSON.stringify(settings));
    const insM = db.prepare(
      'INSERT INTO materials (id, name, type, brand, color, price_per_kg, notes, updated_at) VALUES (?,?,?,?,?,?,?,?)'
    );
    for (const m of d.materials) {
      insM.run(int(m.id, 1), STR(m.name, 80) || 'Material', STR(m.type, 40), STR(m.brand, 80), STR(m.color, 60),
        num(m.pricePerKg), STR(m.notes, 500), m.updatedAt || nowISO());
    }
    const insQ = db.prepare(
      `INSERT INTO quotes (id, number, status, client_name, title, total, created_at, updated_at, data)
       VALUES (?,?,?,?,?,?,?,?,?)`
    );
    let max = 0;
    for (const q of d.quotes) {
      const { quote, error } = sanitizeQuote(q, settings);
      if (error) continue;
      const number = int(q.number, 1);
      max = Math.max(max, number);
      insQ.run(int(q.id, 1), number, STATUSES.includes(q.status) ? q.status : 'pendiente', quote.client.name,
        quote.items.map((i) => i.name).join(', ').slice(0, 200), quote.totals.total,
        q.createdAt || nowISO(), q.updatedAt || nowISO(), JSON.stringify(quote));
    }
    setKV.run('nextNumber', String(Math.max(int(d.nextNumber, 1), max + 1)));
    // Las copias anteriores a pedidos/finanzas no traen esas tablas: en ese caso se conservan.
    if (Array.isArray(d.orders) || Array.isArray(d.transactions)) biz.restore(d);
  });
  res.json({ ok: true });
});

api.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Error interno del servidor.' });
});

app.use('/api', api);
app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada.' }));

// Archivos estáticos (la PWA). El service worker y el manifest no se cachean en HTTP.
const PUBLIC = path.join(__dirname, 'public');
app.use(express.static(PUBLIC, {
  setHeaders(res, file) {
    if (/sw\.js$|\.webmanifest$|index\.html$/.test(file)) res.setHeader('Cache-Control', 'no-cache');
  },
}));
app.get('*', (req, res) => res.sendFile(path.join(PUBLIC, 'index.html')));

// ---------------------------------------------------------------- Copias automáticas
async function snapshot(tag = 'auto') {
  try {
    const name = `presupuestos-${nowISO().slice(0, 10)}-${tag}.db`;
    await sqliteBackup(db, path.join(BACKUP_DIR, name));
    const files = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('-auto.db')).sort();
    for (const f of files.slice(0, Math.max(0, files.length - 14))) fs.unlinkSync(path.join(BACKUP_DIR, f));
  } catch (e) {
    console.error('No se pudo crear la copia de seguridad:', e.message);
  }
}
snapshot();
setInterval(snapshot, 24 * 3600 * 1000).unref();

app.listen(PORT, () => {
  console.log(`Presupuestos 3D escuchando en http://localhost:${PORT}`);
  console.log(`Datos en: ${DATA_DIR}`);
  if (!APP_PASSWORD) console.warn('AVISO: APP_PASSWORD no está definida; la app no pide contraseña (solo para uso local).');
});
