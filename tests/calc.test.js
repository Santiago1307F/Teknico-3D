import { test } from 'node:test';
import assert from 'node:assert/strict';
import { num, roundPrice, calcItem, calcQuote } from '../public/js/calc.js';

const costs = {
  pricePerKg: 20000, kwhPrice: 200, printerWatts: 150, wearPerHour: 300,
  laborPerHour: 6000, failurePct: 10, extras: 500, marginPct: 100,
};

test('num tolera formatos argentinos y valores inválidos', () => {
  assert.equal(num('12,5'), 12.5);
  assert.equal(num('1.234,56'), 1234.56);
  assert.equal(num('$ 2500'), 2500);
  assert.equal(num('25.000'), 25000);
  assert.equal(num('1.250.000'), 1250000);
  assert.equal(num('1.5'), 1.5);
  assert.equal(num('abc'), 0);
  assert.equal(num(-5), 0);
  assert.equal(num(Infinity), 0);
  assert.equal(num(''), 0);
});

test('roundPrice redondea hacia arriba al múltiplo', () => {
  assert.equal(roundPrice(12345, 100), 12400);
  assert.equal(roundPrice(12300, 100), 12300);
  assert.equal(roundPrice(12.345, 0), 12.35);
});

test('calcItem calcula cada componente del costo', () => {
  // 100 g, 5 h de impresión, 30 min de trabajo manual
  const r = calcItem({ qty: 2, grams: 100, printHours: 5, printMinutes: 0, laborHours: 0, laborMinutes: 30, costs });
  assert.equal(r.material, 2000);            // 0,1 kg * 20000
  assert.equal(r.electricity, 150);          // 0,15 kW * 5 h * 200
  assert.equal(r.wear, 1500);                // 5 h * 300
  assert.equal(r.failure, 365);              // 10% de (2000+150+1500)
  assert.equal(r.labor, 3000);               // 0,5 h * 6000
  assert.equal(r.extras, 500);
  assert.equal(r.unitCost, 7515);
  assert.equal(r.unitPrice, 15030);          // +100%
  assert.equal(r.unitProfit, 7515);
  assert.equal(r.totalPrice, 30060);
  assert.equal(r.totalCost, 15030);
});

test('calcItem aplica redondeo y precio manual', () => {
  const base = { qty: 1, grams: 100, printHours: 5, laborMinutes: 30, costs };
  assert.equal(calcItem(base, { rounding: 100 }).unitPrice, 15100);
  const m = calcItem({ ...base, useManualPrice: true, manualPrice: '12000' }, { rounding: 100 });
  assert.equal(m.isManual, true);
  assert.equal(m.unitPrice, 12000);
  assert.equal(m.unitProfit, 12000 - 7515);
});

test('calcItem nunca devuelve NaN con datos vacíos', () => {
  const r = calcItem({});
  for (const [k, v] of Object.entries(r)) {
    if (typeof v === 'number') assert.ok(Number.isFinite(v), `${k} no es finito`);
  }
  assert.equal(r.qty, 1);
  assert.equal(r.unitPrice, 0);
});

test('calcQuote suma ítems y aplica descuentos acotados', () => {
  const items = [
    { qty: 2, grams: 100, printHours: 5, laborMinutes: 30, costs },
    { qty: 1, useManualPrice: true, manualPrice: 10000, costs },
  ];
  const settings = { pricing: { rounding: 0 } };
  const pct = calcQuote({ items, discount: { type: 'percent', value: 10 } }, settings);
  assert.equal(pct.subtotal, 40060);
  assert.equal(pct.discount, 4006);
  assert.equal(pct.total, 36054);
  assert.equal(pct.units, 3);
  const amt = calcQuote({ items, discount: { type: 'amount', value: 999999 } }, settings);
  assert.equal(amt.discount, 40060); // no puede superar el subtotal
  assert.equal(amt.total, 0);
  const over = calcQuote({ items, discount: { type: 'percent', value: 250 } }, settings);
  assert.equal(over.total, 0); // el porcentaje se limita a 100
});
