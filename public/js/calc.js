// Lógica de cálculo de costos y precios.
// Módulo puro: lo usan tanto el navegador como el servidor (que recalcula
// los totales antes de guardar para que nunca queden valores inconsistentes).

/** Convierte cualquier entrada en un número finito >= 0 (acepta coma decimal). */
export function num(v, { min = 0, max = 1e12 } = {}) {
  if (typeof v === 'string') {
    let s = v.trim().replace(/\s|\$/g, '');
    // "1.234,56" -> "1234.56" ; "12,5" -> "12.5"
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); // "25.000" -> 25000
    v = s;
  }
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.min(Math.max(n, min), max);
}

/** Entero >= min. */
export function int(v, min = 0, max = 1e9) {
  return Math.round(num(v, { min, max }));
}

/** Redondea hacia arriba al múltiplo indicado (0 o 1 = sin redondeo, solo centavos). */
export function roundPrice(value, step) {
  const s = num(step);
  if (s <= 1) return Math.round(value * 100) / 100;
  return Math.ceil(value / s - 1e-9) * s;
}

const r2 = (n) => Math.round(n * 100) / 100;

/** Minutos totales a partir de horas + minutos. */
export function toMinutes(hours, minutes) {
  return num(hours) * 60 + num(minutes);
}

/** Valores de costo por defecto para un ítem nuevo, a partir de la configuración. */
export function defaultItemCosts(settings, material) {
  const c = settings?.costs || {};
  return {
    pricePerKg: num(material?.pricePerKg ?? c.defaultFilamentPrice ?? 0),
    kwhPrice: num(c.kwhPrice),
    printerWatts: num(c.printerWatts),
    wearPerHour: num(c.wearPerHour),
    laborPerHour: num(c.laborPerHour),
    failurePct: num(c.failurePct, { max: 1000 }),
    extras: num(c.extrasPerUnit),
    marginPct: num(settings?.pricing?.marginPct, { max: 10000 }),
  };
}

/**
 * Calcula un ítem (producto) del presupuesto.
 * Todos los valores son por unidad salvo los "total*".
 */
export function calcItem(item = {}, { rounding = 0 } = {}) {
  const c = item.costs || {};
  const qty = int(item.qty, 1, 1e6) || 1;
  const grams = num(item.grams);
  const printMin = toMinutes(item.printHours, item.printMinutes);
  const laborMin = toMinutes(item.laborHours, item.laborMinutes);
  const printH = printMin / 60;
  const laborH = laborMin / 60;

  const material = (grams / 1000) * num(c.pricePerKg);
  const electricity = (num(c.printerWatts) / 1000) * printH * num(c.kwhPrice);
  const wear = printH * num(c.wearPerHour);
  const failure = (material + electricity + wear) * (num(c.failurePct, { max: 1000 }) / 100);
  const labor = laborH * num(c.laborPerHour);
  const extras = num(c.extras);

  const unitCost = material + electricity + wear + failure + labor + extras;
  const marginPct = num(c.marginPct, { max: 10000 });
  const autoUnitPrice = roundPrice(unitCost * (1 + marginPct / 100), rounding);

  const manual = item.useManualPrice && item.manualPrice !== '' && item.manualPrice != null;
  const unitPrice = manual ? r2(num(item.manualPrice)) : autoUnitPrice;
  const unitProfit = unitPrice - unitCost;

  return {
    qty,
    grams,
    printMinutes: printMin,
    laborMinutes: laborMin,
    material: r2(material),
    electricity: r2(electricity),
    wear: r2(wear),
    failure: r2(failure),
    labor: r2(labor),
    extras: r2(extras),
    unitCost: r2(unitCost),
    marginPct,
    autoUnitPrice: r2(autoUnitPrice),
    unitPrice: r2(unitPrice),
    unitProfit: r2(unitProfit),
    isManual: !!manual,
    totalCost: r2(unitCost * qty),
    totalPrice: r2(unitPrice * qty),
    totalProfit: r2(unitProfit * qty),
    effectiveMarginPct: unitCost > 0 ? r2((unitProfit / unitCost) * 100) : 0,
  };
}

/** Calcula el presupuesto completo (ítems, descuento y totales). */
export function calcQuote(quote = {}, settings = {}) {
  const rounding = num(settings?.pricing?.rounding);
  const items = (quote.items || []).map((it) => calcItem(it, { rounding }));
  const subtotal = r2(items.reduce((a, i) => a + i.totalPrice, 0));
  const totalCost = r2(items.reduce((a, i) => a + i.totalCost, 0));

  const d = quote.discount || {};
  let discount = 0;
  if (d.type === 'amount') discount = num(d.value);
  else discount = subtotal * (num(d.value, { max: 100 }) / 100);
  discount = r2(Math.min(discount, subtotal));

  const total = r2(subtotal - discount);
  const profit = r2(total - totalCost);
  const units = items.reduce((a, i) => a + i.qty, 0);
  const grams = r2(items.reduce((a, i) => a + i.grams * i.qty, 0));
  return { items, subtotal, discount, total, totalCost, profit, units, grams };
}
