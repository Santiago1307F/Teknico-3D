// Prueba de punta a punta de la API: levanta el servidor con una base temporal.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p3d-test-'));
const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}/api`;
let proc;
let token = '';

async function call(p, { method = 'GET', body, auth = true } = {}) {
  const headers = {};
  if (auth && token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

before(async () => {
  proc = spawn(process.execPath, ['server.js'], {
    cwd: root, env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, APP_PASSWORD: 'clave-test' }, stdio: 'pipe',
  });
  for (let i = 0; i < 50; i++) {
    try { await fetch(BASE + '/auth/status'); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error('El servidor no arrancó');
});
after(async () => {
  if (proc && proc.exitCode === null) {
    const exited = new Promise((r) => proc.once('exit', r));
    proc.kill();
    await exited;
  }
  try { fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows puede demorar en liberar */ }
});

const costs = { pricePerKg: 20000, kwhPrice: 200, printerWatts: 150, wearPerHour: 300, laborPerHour: 6000, failurePct: 10, extras: 500, marginPct: 100 };
const sample = {
  client: { name: 'Ana Gómez', phone: '11 5555-0000', email: 'ana@ejemplo.com', company: '' },
  items: [{ name: 'Soporte', qty: 2, grams: 100, printHours: 5, laborMinutes: 30, costs }],
  discount: { type: 'percent', value: 10 },
  validityDays: 15, fabricationTime: '3 días', conditions: 'Seña 50%', notes: '',
};

test('requiere contraseña', async () => {
  const s = await call('/auth/status', { auth: false });
  assert.equal(s.data.required, true);
  assert.equal((await call('/quotes', { auth: false })).status, 401);
  assert.equal((await call('/auth/login', { method: 'POST', body: { password: 'mala' } })).status, 401);
  const ok = await call('/auth/login', { method: 'POST', body: { password: 'clave-test' } });
  assert.equal(ok.status, 200);
  token = ok.data.token;
  assert.equal((await call('/quotes')).status, 200);
});

test('materiales iniciales y CRUD', async () => {
  const list = (await call('/materials')).data;
  assert.deepEqual(list.map((m) => m.name).sort(), ['ABS', 'PETG', 'PLA', 'TPU']);
  const bad = await call('/materials', { method: 'POST', body: { name: 'X', pricePerKg: 0 } });
  assert.equal(bad.status, 400);
  const m = (await call('/materials', { method: 'POST', body: { name: 'PLA Silk', type: 'PLA', pricePerKg: '31.500' } })).data;
  assert.equal(m.pricePerKg, 31500);
  const up = (await call(`/materials/${m.id}`, { method: 'PUT', body: { ...m, pricePerKg: 33000 } })).data;
  assert.equal(up.pricePerKg, 33000);
  assert.equal((await call(`/materials/${m.id}`, { method: 'DELETE' })).status, 200);
});

test('valida presupuestos', async () => {
  const noName = await call('/quotes', { method: 'POST', body: { ...sample, client: { ...sample.client, name: '' } } });
  assert.equal(noName.status, 400);
  const noItems = await call('/quotes', { method: 'POST', body: { ...sample, items: [] } });
  assert.equal(noItems.status, 400);
  const badMail = await call('/quotes', { method: 'POST', body: { ...sample, client: { ...sample.client, email: 'no-es-mail' } } });
  assert.equal(badMail.status, 400);
});

test('crea, numera, edita, cambia estado, duplica y elimina', async () => {
  const a = (await call('/quotes', { method: 'POST', body: sample })).data;
  const b = (await call('/quotes', { method: 'POST', body: sample })).data;
  assert.equal(b.number, a.number + 1);
  // Totales recalculados en el servidor: 2 x 15100 (redondeo 100) = 30200 - 10% = 27180
  assert.equal(a.totals.subtotal, 30200);
  assert.equal(a.total, 27180);
  assert.equal(a.status, 'pendiente');

  const edited = (await call(`/quotes/${a.id}`, { method: 'PUT', body: { ...sample, discount: { type: 'amount', value: 200 } } })).data;
  assert.equal(edited.total, 30000);
  assert.equal(edited.number, a.number);

  const st = (await call(`/quotes/${a.id}/status`, { method: 'PATCH', body: { status: 'aceptado' } })).data;
  assert.equal(st.status, 'aceptado');
  assert.equal((await call(`/quotes/${a.id}/status`, { method: 'PATCH', body: { status: 'otro' } })).status, 400);

  const dup = (await call(`/quotes/${a.id}/duplicate`, { method: 'POST' })).data;
  assert.equal(dup.number, b.number + 1);
  assert.equal(dup.status, 'pendiente');
  assert.equal(dup.total, 30000);

  const stats = (await call('/stats')).data;
  assert.equal(stats.accepted, 1);
  assert.equal(stats.pending, 2);
  assert.equal(stats.monthCount, 3);
  assert.equal(stats.monthTotal, 30000 + 27180 + 30000);

  const search = (await call('/quotes?q=Ana&status=pendiente')).data;
  assert.equal(search.length, 2);

  assert.equal((await call(`/quotes/${b.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await call(`/quotes/${b.id}`)).status, 404);
  // El número no se reutiliza
  const c = (await call('/quotes', { method: 'POST', body: sample })).data;
  assert.equal(c.number, dup.number + 1);
});

test('configuración: guarda, sanea y protege la numeración', async () => {
  const s = (await call('/settings')).data;
  const saved = (await call('/settings', { method: 'PUT', body: { ...s, pricing: { marginPct: '-50', rounding: 7 }, nextNumber: s.nextNumber + 10 } })).data;
  assert.equal(saved.pricing.marginPct, 0);
  assert.equal(saved.pricing.rounding, 0);
  assert.equal(saved.nextNumber, s.nextNumber + 10);
  const lower = await call('/settings', { method: 'PUT', body: { ...saved, nextNumber: 1 } });
  assert.equal(lower.status, 400);
});

test('copia de seguridad y restauración', async () => {
  const backup = (await call('/backup')).data;
  assert.equal(backup.app, 'presupuestos-3d');
  const n = backup.quotes.length;
  await call('/quotes', { method: 'POST', body: sample });
  assert.equal((await call('/quotes')).data.length, n + 1);
  assert.equal((await call('/restore', { method: 'POST', body: backup })).status, 200);
  assert.equal((await call('/quotes')).data.length, n);
  assert.equal((await call('/settings')).data.nextNumber, backup.nextNumber);
  assert.ok(fs.readdirSync(path.join(dataDir, 'backups')).length >= 2);
});

test('pedidos: desde presupuesto, seña, cobros, estados y saldo', async () => {
  // Volvemos al redondeo a $100 (una prueba anterior lo desactivó) para que el total sea 27180.
  const { nextNumber, ...s } = (await call('/settings')).data;
  await call('/settings', { method: 'PUT', body: { ...s, pricing: { marginPct: 100, rounding: 100 } } });
  const q = (await call('/quotes', { method: 'POST', body: sample })).data; // total 27180
  const created = await call('/orders', { method: 'POST', body: { quoteId: q.id, dueDate: '2026-12-20', deposit: { amount: 10000, method: 'Transferencia', date: '2026-12-01' } } });
  assert.equal(created.status, 201);
  const o = created.data;
  assert.equal(o.total, 27180);
  assert.equal(o.paid, 10000);
  assert.equal(o.balance, 17180);
  assert.equal(o.status, 'en_cola');
  assert.equal(o.dueDate, '2026-12-20');
  assert.ok(o.cost > 0);
  assert.equal(o.payments.length, 1);
  // El presupuesto queda aceptado y vinculado; no se puede crear otro pedido del mismo
  const qd = (await call(`/quotes/${q.id}`)).data;
  assert.equal(qd.status, 'aceptado');
  assert.equal(qd.order.id, o.id);
  const again = await call('/orders', { method: 'POST', body: { quoteId: q.id } });
  assert.equal(again.status, 409);
  assert.equal(again.data.id, o.id);

  assert.equal((await call(`/orders/${o.id}/payments`, { method: 'POST', body: { amount: 0 } })).status, 400);
  const paid = (await call(`/orders/${o.id}/payments`, { method: 'POST', body: { amount: '17.180', date: '2026-12-05' } })).data;
  assert.equal(paid.balance, 0);
  const st = (await call(`/orders/${o.id}/status`, { method: 'PATCH', body: { status: 'entregado' } })).data;
  assert.equal(st.status, 'entregado');
  assert.ok(st.deliveredAt);

  // Pedido manual
  const manual = await call('/orders', { method: 'POST', body: { client: { name: 'Pedro' }, title: 'Llaveros', total: 5000 } });
  assert.equal(manual.status, 201);
  assert.equal(manual.data.number, o.number + 1);
  assert.equal((await call('/orders', { method: 'POST', body: { client: { name: 'X' }, title: 'Y', total: 0 } })).status, 400);
  const active = (await call('/orders?status=activos')).data;
  assert.equal(active.length, 2); // manual + el creado automáticamente al aceptar un presupuesto antes
});

test('finanzas: gastos, inversiones, resumen y por cobrar', async () => {
  assert.equal((await call('/transactions', { method: 'POST', body: { type: 'gasto', category: '', amount: 100 } })).status, 400);
  assert.equal((await call('/transactions', { method: 'POST', body: { type: 'otro', category: 'x', amount: 100 } })).status, 400);
  await call('/transactions', { method: 'POST', body: { type: 'gasto', category: 'Filamento', amount: 22000, date: '2026-12-02', description: '1 kg PLA' } });
  const inv = (await call('/transactions', { method: 'POST', body: { type: 'inversion', category: 'Impresora', amount: 800000, date: '2026-12-03' } })).data;
  await call('/transactions', { method: 'POST', body: { type: 'ingreso', category: 'Otros', amount: 3000, date: '2026-11-15' } });

  const f = (await call('/finance?month=2026-12')).data;
  assert.equal(f.income, 27180);       // cobros del pedido en diciembre
  assert.equal(f.expenses, 22000);
  assert.equal(f.investments, 800000);
  assert.equal(f.result, 5180);
  assert.equal(f.totals.income, 30180);
  assert.equal(f.totals.operatingProfit, 8180);
  assert.equal(f.totals.net, 8180 - 800000);
  assert.equal(f.totals.recoveryPct, 1);
  assert.equal(f.receivable, 35000);   // pedido manual (5000) + pedido automático del presupuesto aceptado (30000)
  assert.ok(f.byCategory.find((c) => c.category === 'Filamento'));

  const edited = (await call(`/transactions/${inv.id}`, { method: 'PUT', body: { ...inv, amount: 750000 } })).data;
  assert.equal(edited.amount, 750000);
  const dec = (await call('/transactions?month=2026-12')).data;
  assert.equal(dec.length, 4);

  const stats = (await call('/stats')).data;
  assert.equal(stats.activeOrders, 2);
  assert.equal(stats.receivable, 35000);

  // Borrar un pedido borra sus cobros
  const orders = (await call('/orders')).data;
  const delivered = orders.find((o) => o.status === 'entregado');
  await call(`/orders/${delivered.id}`, { method: 'DELETE' });
  assert.equal((await call('/finance?month=2026-12')).data.income, 0);
});

test('la copia de seguridad incluye pedidos y movimientos', async () => {
  const backup = (await call('/backup')).data;
  assert.ok(Array.isArray(backup.orders) && backup.orders.length >= 1);
  assert.ok(Array.isArray(backup.transactions) && backup.transactions.length >= 3);
  await call('/transactions', { method: 'POST', body: { type: 'gasto', category: 'Otros', amount: 1 } });
  assert.equal((await call('/restore', { method: 'POST', body: backup })).status, 200);
  assert.equal((await call('/transactions')).data.length, backup.transactions.length);
  assert.equal((await call('/orders')).data.length, backup.orders.length);
});
