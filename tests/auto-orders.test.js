// Presupuestos aceptados → pedidos en cola automáticamente.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p3d-auto-'));
const PORT = 3998;
const BASE = `http://127.0.0.1:${PORT}/api`;
let proc;

async function start() {
  proc = spawn(process.execPath, ['server.js'], {
    cwd: root, env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, APP_PASSWORD: '' }, stdio: 'pipe',
  });
  for (let i = 0; i < 50; i++) {
    try { await fetch(BASE + '/auth/status'); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error('El servidor no arrancó');
}
async function stop() {
  if (proc && proc.exitCode === null) {
    const exited = new Promise((r) => proc.once('exit', r));
    proc.kill();
    await exited;
  }
}
async function call(p, { method = 'GET', body } = {}) {
  const res = await fetch(BASE + p, {
    method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
after(async () => {
  await stop();
  try { fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* */ }
});

const costs = { pricePerKg: 20000, kwhPrice: 200, printerWatts: 150, wearPerHour: 300, laborPerHour: 6000, failurePct: 10, extras: 0, marginPct: 100 };
const sample = {
  client: { name: 'Ana Gómez', phone: '11 5555-0000' },
  items: [{ name: 'Soporte', qty: 2, grams: 100, printHours: 5, costs }],
  discount: { type: 'percent', value: 0 },
};

test('al aceptar un presupuesto se crea su pedido en cola (una sola vez)', async () => {
  await start();
  const q = (await call('/quotes', { method: 'POST', body: sample })).data;
  assert.equal((await call('/orders?status=')).data.length, 0);

  const r = (await call(`/quotes/${q.id}/status`, { method: 'PATCH', body: { status: 'aceptado' } })).data;
  assert.equal(r.status, 'aceptado');
  assert.equal(r.orderCreated, true);
  const orders = (await call('/orders?status=')).data;
  assert.equal(orders.length, 1);
  assert.equal(orders[0].status, 'en_cola');
  assert.equal(orders[0].quoteId, q.id);
  assert.equal(orders[0].total, q.total);
  assert.equal(orders[0].clientName, 'Ana Gómez');
  assert.equal(r.order.id, orders[0].id);

  // Volver a pendiente y aceptar otra vez no duplica
  await call(`/quotes/${q.id}/status`, { method: 'PATCH', body: { status: 'pendiente' } });
  const again = (await call(`/quotes/${q.id}/status`, { method: 'PATCH', body: { status: 'aceptado' } })).data;
  assert.equal(again.orderCreated, false);
  assert.equal((await call('/orders?status=')).data.length, 1);

  // Rechazado o pendiente no crean pedidos
  const q2 = (await call('/quotes', { method: 'POST', body: sample })).data;
  await call(`/quotes/${q2.id}/status`, { method: 'PATCH', body: { status: 'rechazado' } });
  assert.equal((await call('/orders?status=')).data.length, 1);
  await stop();
});

test('los presupuestos ya aceptados sin pedido se convierten una única vez al actualizar', async () => {
  // Simula datos anteriores a esta función: un aceptado sin pedido y sin la marca de conversión.
  const db = new DatabaseSync(path.join(dataDir, 'presupuestos.db'));
  db.exec("UPDATE quotes SET status = 'aceptado' WHERE status = 'rechazado'");
  db.exec("DELETE FROM kv WHERE key = 'autoOrdersBackfill'");
  db.close();

  await start();
  let orders = (await call('/orders?status=')).data;
  assert.equal(orders.length, 2);
  assert.ok(orders.every((o) => o.status === 'en_cola'));

  // Si el usuario borra un pedido, reiniciar no lo vuelve a crear
  await call(`/orders/${orders[0].id}`, { method: 'DELETE' });
  await stop();
  await start();
  orders = (await call('/orders?status=')).data;
  assert.equal(orders.length, 1);
  await stop();
});
