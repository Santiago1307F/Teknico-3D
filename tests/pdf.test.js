import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { jsPDF } from 'jspdf';
import { buildQuotePdf, quoteFileName } from '../public/js/pdf.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const logo = 'data:image/png;base64,' + fs.readFileSync(path.join(here, '../public/icons/icon-192.png')).toString('base64');

const costs = { pricePerKg: 22000, kwhPrice: 180, printerWatts: 150, wearPerHour: 250, laborPerHour: 6000, failurePct: 10, extras: 0, marginPct: 100 };
const settings = {
  currency: 'ARS',
  business: { name: 'Taller Ñandú 3D', tagline: 'Impresión 3D a medida', logo, phone: '+54 9 11 5555-5555', email: 'hola@ejemplo.com', website: 'ejemplo.com', instagram: '@taller3d', address: 'Córdoba, Argentina', taxId: '20-12345678-9' },
  pricing: { marginPct: 100, rounding: 100 },
  quote: { footer: '¡Gracias por su confianza!' },
};
const quote = {
  number: 27, createdAt: '2026-11-30T15:00:00Z', currency: 'ARS', validityDays: 15,
  fabricationTime: '5 a 7 días hábiles',
  conditions: 'Forma de pago: 50% de seña y saldo contra entrega.\nLos colores pueden variar levemente.',
  notes: 'Incluye una prueba de color previa.',
  client: { name: 'María José Peña', phone: '351 555-1234', email: 'maria@cliente.com', company: 'Diseños Peña SRL' },
  discount: { type: 'percent', value: 10 },
  items: [
    { name: 'Maceta geométrica', description: 'Maceta low-poly de 12 cm con plato y orificio de drenaje.', photo: logo, qty: 4, materialName: 'PLA', color: 'Blanco mate', grams: 85, printHours: 4, printMinutes: 30, laborMinutes: 15, costs },
    { name: 'Llavero personalizado con logo', description: '', qty: 50, materialName: 'PETG', color: 'Azul', grams: 6, printMinutes: 20, laborMinutes: 2, costs },
    { name: 'Repuesto de engranaje', description: 'Pieza técnica reforzada al 60% de relleno.', qty: 2, materialName: 'ABS', color: 'Negro', useManualPrice: true, manualPrice: 15000, costs },
  ],
};

test('genera un PDF válido con todos los datos', () => {
  const doc = buildQuotePdf(jsPDF, { quote, settings });
  const buf = Buffer.from(doc.output('arraybuffer'));
  assert.ok(buf.subarray(0, 5).toString() === '%PDF-');
  assert.ok(buf.length > 3000);
  const outDir = path.join(here, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, quoteFileName(quote, settings)), buf);
});

test('soporta muchos productos (varias páginas)', () => {
  const many = { ...quote, items: Array.from({ length: 25 }, (_, i) => ({ ...quote.items[i % 3], name: `Producto ${i + 1}` })) };
  const doc = buildQuotePdf(jsPDF, { quote: many, settings });
  assert.ok(doc.getNumberOfPages() >= 2);
});

test('nombre de archivo seguro', () => {
  assert.equal(quoteFileName(quote, settings), 'Presupuesto-0027-María-José-Peña.pdf');
});
