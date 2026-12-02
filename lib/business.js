// Pedidos, cobros y movimientos financieros (ingresos, gastos e inversiones).
import { num, int } from '../public/js/calc.js';

export const ORDER_STATUSES = ['en_cola', 'en_produccion', 'terminado', 'entregado', 'cancelado'];
export const TX_TYPES = ['ingreso', 'gasto', 'inversion'];
const PAYMENT_CATEGORY = 'Cobro de pedido';

const STR = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
/** Fecha de hoy en Argentina (YYYY-MM-DD). */
export const todayAR = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);

export function setupBusinessSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      number INTEGER NOT NULL UNIQUE,
      quote_id INTEGER UNIQUE,
      status TEXT NOT NULL DEFAULT 'en_cola',
      client_name TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      total REAL NOT NULL DEFAULT 0,
      cost REAL NOT NULL DEFAULT 0,
      due_date TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      data TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      type TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL,
      method TEXT NOT NULL DEFAULT '',
      order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date);
    CREATE INDEX IF NOT EXISTS idx_tx_order ON transactions(order_id);
  `);
}

export function registerBusiness(api, { db, tx, getKV, setKV, nowISO, calcQuote, getSettings }) {
  const paidStmt = db.prepare(
    "SELECT COALESCE(SUM(amount),0) AS paid FROM transactions WHERE order_id = ? AND type = 'ingreso'"
  );

  function rowToOrder(r, { full = true } = {}) {
    const paid = paidStmt.get(r.id).paid;
    const base = {
      id: r.id, number: r.number, quoteId: r.quote_id, status: r.status, clientName: r.client_name,
      title: r.title, total: r.total, cost: r.cost, dueDate: r.due_date, paid,
      balance: Math.max(0, Math.round((r.total - paid) * 100) / 100),
      createdAt: r.created_at, updatedAt: r.updated_at,
    };
    if (!full) return base;
    const payments = db.prepare('SELECT * FROM transactions WHERE order_id = ? ORDER BY date, id').all(r.id).map(rowToTx);
    return { ...base, ...JSON.parse(r.data), payments };
  }
  const getOrder = (id) => db.prepare('SELECT * FROM orders WHERE id = ?').get(id);

  function nextOrderNumber() {
    const row = getKV.get('nextOrderNumber');
    if (row) return int(row.value, 1);
    return (db.prepare('SELECT MAX(number) AS m FROM orders').get().m || 0) + 1;
  }

  function sanitizeOrder(b) {
    const c = b?.client || {};
    const o = {
      client: { name: STR(c.name, 120), phone: STR(c.phone, 40), email: STR(c.email, 120) },
      title: STR(b?.title, 200),
      description: STR(b?.description, 2000),
      items: Array.isArray(b?.items) ? b.items.slice(0, 50).map((i) => ({
        name: STR(i.name, 150), qty: int(i.qty, 1, 1e6), unitPrice: num(i.unitPrice, { max: 1e12 }),
      })) : [],
      notes: STR(b?.notes, 2000),
      total: num(b?.total, { max: 1e12 }),
      cost: num(b?.cost, { max: 1e12 }),
      dueDate: b?.dueDate && isDate(b.dueDate) ? b.dueDate : null,
      quoteNumber: b?.quoteNumber ? int(b.quoteNumber) : null,
    };
    if (!o.client.name) return { error: 'Ingresá el nombre del cliente.' };
    if (!o.title) o.title = o.items.map((i) => i.name).join(', ').slice(0, 200);
    if (!o.title) return { error: 'Describí qué incluye el pedido.' };
    if (!(o.total > 0)) return { error: 'El total del pedido debe ser mayor a 0.' };
    return { order: o };
  }

  function sanitizeTx(b, { forPayment = false } = {}) {
    const t = {
      date: isDate(b?.date) ? b.date : todayAR(),
      type: forPayment ? 'ingreso' : b?.type,
      category: forPayment ? PAYMENT_CATEGORY : STR(b?.category, 60),
      description: STR(b?.description, 300),
      amount: Math.round(num(b?.amount, { max: 1e12 }) * 100) / 100,
      method: STR(b?.method, 40),
    };
    if (!TX_TYPES.includes(t.type)) return { error: 'Tipo de movimiento inválido.' };
    if (!(t.amount > 0)) return { error: 'El monto debe ser mayor a 0.' };
    if (!forPayment && !t.category) return { error: 'Elegí una categoría.' };
    return { t };
  }

  function insertOrder(o, quoteId = null) {
    return tx(() => {
      const number = nextOrderNumber();
      const now = nowISO();
      const { total, cost, dueDate, ...data } = o;
      const r = db.prepare(
        `INSERT INTO orders (number, quote_id, status, client_name, title, total, cost, due_date, created_at, updated_at, data)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`
      ).run(number, quoteId, 'en_cola', o.client.name, o.title, total, cost, dueDate, now, now, JSON.stringify(data));
      setKV.run('nextOrderNumber', String(number + 1));
      return r.lastInsertRowid;
    });
  }

  function insertPayment(orderId, p, order) {
    db.prepare(
      `INSERT INTO transactions (date, type, category, description, amount, method, order_id, created_at)
       VALUES (?,?,?,?,?,?,?,?)`
    ).run(p.date, 'ingreso', PAYMENT_CATEGORY,
      p.description || `Pedido P-${String(order.number).padStart(4, '0')} · ${order.client_name}`,
      p.amount, p.method, orderId, nowISO());
  }

  // ---------------------------------------------------------------- Pedidos
  api.get('/orders', (req, res) => {
    const where = [];
    const params = [];
    if (req.query.status === 'activos') where.push("status IN ('en_cola','en_produccion','terminado')");
    else if (ORDER_STATUSES.includes(req.query.status)) { where.push('status = ?'); params.push(req.query.status); }
    const q = STR(req.query.q, 100).replace(/[%_]/g, '');
    if (q) {
      where.push('(client_name LIKE ? OR title LIKE ? OR CAST(number AS TEXT) LIKE ?)');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    const rows = db.prepare(
      `SELECT * FROM orders ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY number DESC LIMIT 1000`
    ).all(...params);
    res.json(rows.map((r) => rowToOrder(r, { full: false })));
  });

  api.get('/orders/:id', (req, res) => {
    const r = getOrder(int(req.params.id));
    if (!r) return res.status(404).json({ error: 'Pedido no encontrado.' });
    res.json(rowToOrder(r));
  });

  /** Datos del pedido a partir de la fila de un presupuesto. */
  function orderBaseFromQuote(qrow, { dueDate = null, notes } = {}) {
    const q = JSON.parse(qrow.data);
    const t = calcQuote(q, getSettings());
    return {
      client: q.client,
      title: q.items.map((i) => i.name).join(', '),
      description: q.items.map((i, n) => `${t.items[n].qty} × ${i.name}${i.materialName ? ` (${i.materialName}${i.color ? ' ' + i.color : ''})` : ''}`).join('\n'),
      items: q.items.map((i, n) => ({ name: i.name, qty: t.items[n].qty, unitPrice: t.items[n].unitPrice })),
      total: t.total, cost: t.totalCost, quoteNumber: qrow.number,
      dueDate, notes: notes ?? q.notes,
    };
  }

  /**
   * Garantiza que un presupuesto aceptado tenga su pedido (en cola).
   * Devuelve { id, number, created } o null si no se pudo crear (p. ej. total 0).
   */
  function ensureOrderForQuote(quoteId) {
    const existing = db.prepare('SELECT id, number FROM orders WHERE quote_id = ?').get(quoteId);
    if (existing) return { ...existing, created: false };
    const qrow = db.prepare('SELECT * FROM quotes WHERE id = ?').get(quoteId);
    if (!qrow) return null;
    const { order, error } = sanitizeOrder(orderBaseFromQuote(qrow));
    if (error) return null;
    const id = insertOrder(order, quoteId);
    return { id, number: getOrder(id).number, created: true };
  }

  // Crear pedido a partir de un presupuesto (o manual si no se envía quoteId).
  api.post('/orders', (req, res) => {
    const b = req.body || {};
    let quoteId = null;
    let base = b;
    if (b.quoteId) {
      quoteId = int(b.quoteId);
      const existing = db.prepare('SELECT id FROM orders WHERE quote_id = ?').get(quoteId);
      if (existing) return res.status(409).json({ error: 'Ese presupuesto ya tiene un pedido.', id: existing.id });
      const qrow = db.prepare('SELECT * FROM quotes WHERE id = ?').get(quoteId);
      if (!qrow) return res.status(404).json({ error: 'Presupuesto no encontrado.' });
      base = orderBaseFromQuote(qrow, { dueDate: b.dueDate, notes: b.notes });
    }
    const { order, error } = sanitizeOrder(base);
    if (error) return res.status(400).json({ error });
    let deposit = null;
    if (b.deposit && num(b.deposit.amount) > 0) {
      const d = sanitizeTx(b.deposit, { forPayment: true });
      if (d.error) return res.status(400).json({ error: d.error });
      deposit = d.t;
    }
    const id = insertOrder(order, quoteId);
    if (quoteId) {
      db.prepare("UPDATE quotes SET status='aceptado', updated_at=? WHERE id=?").run(nowISO(), quoteId);
    }
    if (deposit) insertPayment(id, { ...deposit, description: '' }, getOrder(id));
    res.status(201).json(rowToOrder(getOrder(id)));
  });

  api.put('/orders/:id', (req, res) => {
    const id = int(req.params.id);
    const row = getOrder(id);
    if (!row) return res.status(404).json({ error: 'Pedido no encontrado.' });
    const prev = JSON.parse(row.data);
    const { order, error } = sanitizeOrder({ ...req.body, quoteNumber: prev.quoteNumber });
    if (error) return res.status(400).json({ error });
    const { total, cost, dueDate, ...data } = order;
    db.prepare(
      'UPDATE orders SET client_name=?, title=?, total=?, cost=?, due_date=?, updated_at=?, data=? WHERE id=?'
    ).run(order.client.name, order.title, total, cost, dueDate, nowISO(), JSON.stringify(data), id);
    res.json(rowToOrder(getOrder(id)));
  });

  api.patch('/orders/:id/status', (req, res) => {
    const status = req.body?.status;
    if (!ORDER_STATUSES.includes(status)) return res.status(400).json({ error: 'Estado inválido.' });
    const id = int(req.params.id);
    const row = getOrder(id);
    if (!row) return res.status(404).json({ error: 'Pedido no encontrado.' });
    const data = JSON.parse(row.data);
    if (status === 'entregado' && !data.deliveredAt) data.deliveredAt = todayAR();
    db.prepare('UPDATE orders SET status=?, updated_at=?, data=? WHERE id=?').run(status, nowISO(), JSON.stringify(data), id);
    res.json(rowToOrder(getOrder(id)));
  });

  api.delete('/orders/:id', (req, res) => {
    const id = int(req.params.id);
    tx(() => {
      db.prepare('DELETE FROM transactions WHERE order_id = ?').run(id);
      db.prepare('DELETE FROM orders WHERE id = ?').run(id);
    });
    res.json({ ok: true });
  });

  api.post('/orders/:id/payments', (req, res) => {
    const id = int(req.params.id);
    const row = getOrder(id);
    if (!row) return res.status(404).json({ error: 'Pedido no encontrado.' });
    const { t, error } = sanitizeTx(req.body, { forPayment: true });
    if (error) return res.status(400).json({ error });
    insertPayment(id, t, row);
    res.status(201).json(rowToOrder(getOrder(id)));
  });

  // ---------------------------------------------------------------- Movimientos
  function rowToTx(r) {
    return {
      id: r.id, date: r.date, type: r.type, category: r.category, description: r.description,
      amount: r.amount, method: r.method, orderId: r.order_id, createdAt: r.created_at,
    };
  }

  api.get('/transactions', (req, res) => {
    const where = [];
    const params = [];
    if (/^\d{4}-\d{2}$/.test(req.query.month || '')) { where.push('date LIKE ?'); params.push(`${req.query.month}-%`); }
    if (TX_TYPES.includes(req.query.type)) { where.push('type = ?'); params.push(req.query.type); }
    const rows = db.prepare(
      `SELECT * FROM transactions ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY date DESC, id DESC LIMIT 2000`
    ).all(...params);
    res.json(rows.map(rowToTx));
  });

  api.post('/transactions', (req, res) => {
    const { t, error } = sanitizeTx(req.body);
    if (error) return res.status(400).json({ error });
    const r = db.prepare(
      `INSERT INTO transactions (date, type, category, description, amount, method, order_id, created_at)
       VALUES (?,?,?,?,?,?,NULL,?)`
    ).run(t.date, t.type, t.category, t.description, t.amount, t.method, nowISO());
    res.status(201).json(rowToTx(db.prepare('SELECT * FROM transactions WHERE id = ?').get(r.lastInsertRowid)));
  });

  api.put('/transactions/:id', (req, res) => {
    const id = int(req.params.id);
    const row = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id);
    if (!row) return res.status(404).json({ error: 'Movimiento no encontrado.' });
    const { t, error } = sanitizeTx(req.body, { forPayment: !!row.order_id });
    if (error) return res.status(400).json({ error });
    db.prepare('UPDATE transactions SET date=?, type=?, category=?, description=?, amount=?, method=? WHERE id=?')
      .run(t.date, t.type, t.category, t.description || row.description, t.amount, t.method, id);
    res.json(rowToTx(db.prepare('SELECT * FROM transactions WHERE id = ?').get(id)));
  });

  api.delete('/transactions/:id', (req, res) => {
    db.prepare('DELETE FROM transactions WHERE id = ?').run(int(req.params.id));
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------- Resumen financiero
  api.get('/finance', (req, res) => {
    const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : todayAR().slice(0, 7);
    res.json(financeSummary(month));
  });

  function financeSummary(month) {
    const sumBy = (where, params = []) => Object.fromEntries(TX_TYPES.map((t) => [t,
      db.prepare(`SELECT COALESCE(SUM(amount),0) AS s FROM transactions WHERE type = ? ${where}`).get(t, ...params).s]));
    const m = sumBy('AND date LIKE ?', [`${month}-%`]);
    const all = sumBy('');
    const byCategory = db.prepare(
      `SELECT type, category, SUM(amount) AS total, COUNT(*) AS n FROM transactions
       WHERE date LIKE ? GROUP BY type, category ORDER BY total DESC`
    ).all(`${month}-%`);
    const receivable = db.prepare(
      `SELECT COALESCE(SUM(MAX(o.total - COALESCE(p.paid,0), 0)),0) AS r FROM orders o
       LEFT JOIN (SELECT order_id, SUM(amount) AS paid FROM transactions WHERE type='ingreso' AND order_id IS NOT NULL GROUP BY order_id) p
       ON p.order_id = o.id WHERE o.status != 'cancelado'`
    ).get().r;
    const months = db.prepare(
      `SELECT substr(date,1,7) AS month,
              SUM(CASE WHEN type='ingreso' THEN amount ELSE 0 END) AS ingreso,
              SUM(CASE WHEN type='gasto' THEN amount ELSE 0 END) AS gasto,
              SUM(CASE WHEN type='inversion' THEN amount ELSE 0 END) AS inversion
       FROM transactions GROUP BY month ORDER BY month DESC LIMIT 12`
    ).all();
    const operatingProfit = all.ingreso - all.gasto;
    return {
      month,
      income: m.ingreso, expenses: m.gasto, investments: m.inversion, result: m.ingreso - m.gasto,
      totals: {
        income: all.ingreso, expenses: all.gasto, investments: all.inversion,
        operatingProfit,
        net: operatingProfit - all.inversion,
        recoveryPct: all.inversion > 0 ? Math.round((operatingProfit / all.inversion) * 1000) / 10 : null,
      },
      receivable: Math.round(receivable * 100) / 100,
      byCategory,
      months: months.reverse(),
    };
  }

  return {
    ensureOrderForQuote,
    /** Una sola vez: crea los pedidos de los presupuestos aceptados que aún no tienen. */
    backfillAcceptedQuotes() {
      if (getKV.get('autoOrdersBackfill')) return 0;
      const rows = db.prepare(
        "SELECT q.id FROM quotes q LEFT JOIN orders o ON o.quote_id = q.id WHERE q.status = 'aceptado' AND o.id IS NULL ORDER BY q.number"
      ).all();
      let n = 0;
      for (const r of rows) if (ensureOrderForQuote(r.id)?.created) n++;
      setKV.run('autoOrdersBackfill', '1');
      return n;
    },
    financeSummary,
    dashboard() {
      const active = db.prepare(
        "SELECT * FROM orders WHERE status IN ('en_cola','en_produccion','terminado') ORDER BY (due_date IS NULL), due_date, number LIMIT 5"
      ).all().map((r) => rowToOrder(r, { full: false }));
      const activeCount = db.prepare(
        "SELECT COUNT(*) AS n FROM orders WHERE status IN ('en_cola','en_produccion','terminado')"
      ).get().n;
      return { activeOrders: activeCount, upcomingOrders: active };
    },
    dump() {
      return {
        nextOrderNumber: nextOrderNumber(),
        orders: db.prepare('SELECT * FROM orders ORDER BY number').all().map((r) => {
          const o = rowToOrder(r);
          delete o.payments;
          return o;
        }),
        transactions: db.prepare('SELECT * FROM transactions ORDER BY id').all().map(rowToTx),
      };
    },
    restore(d) {
      db.exec('DELETE FROM transactions; DELETE FROM orders;');
      const insO = db.prepare(
        `INSERT INTO orders (id, number, quote_id, status, client_name, title, total, cost, due_date, created_at, updated_at, data)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
      );
      let max = 0;
      const ids = new Set();
      for (const o of Array.isArray(d.orders) ? d.orders : []) {
        const { order, error } = sanitizeOrder(o);
        if (error) continue;
        const { total, cost, dueDate, ...data } = order;
        if (o.deliveredAt) data.deliveredAt = STR(o.deliveredAt, 10);
        const number = int(o.number, 1);
        max = Math.max(max, number);
        const quoteExists = o.quoteId && db.prepare('SELECT 1 FROM quotes WHERE id = ?').get(int(o.quoteId));
        insO.run(int(o.id, 1), number, quoteExists ? int(o.quoteId) : null,
          ORDER_STATUSES.includes(o.status) ? o.status : 'en_cola', order.client.name, order.title,
          total, cost, dueDate, o.createdAt || nowISO(), o.updatedAt || nowISO(), JSON.stringify(data));
        ids.add(int(o.id, 1));
      }
      const insT = db.prepare(
        `INSERT INTO transactions (id, date, type, category, description, amount, method, order_id, created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`
      );
      for (const t of Array.isArray(d.transactions) ? d.transactions : []) {
        const orderId = t.orderId && ids.has(int(t.orderId)) ? int(t.orderId) : null;
        const { t: s, error } = sanitizeTx(t, { forPayment: !!orderId });
        if (error) continue;
        insT.run(int(t.id, 1), s.date, s.type, s.category, s.description, s.amount, s.method, orderId, t.createdAt || nowISO());
      }
      setKV.run('nextOrderNumber', String(Math.max(int(d.nextOrderNumber, 1), max + 1)));
    },
  };
}
