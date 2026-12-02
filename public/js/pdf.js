// Generación del presupuesto en PDF con jsPDF.
// Recibe el constructor jsPDF por parámetro para funcionar igual en el
// navegador (window.jspdf.jsPDF) y en Node (pruebas).
import { calcQuote } from './calc.js';
import { money, longDate, addDays, quoteNumber, number } from './format.js';

const INK = [17, 24, 39];
const MUTED = [107, 114, 128];
const LINE = [229, 231, 235];
const SOFT = [246, 247, 249];
const ACCENT = [15, 118, 110];

export function quoteFileName(quote, settings) {
  const biz = (settings?.business?.name || 'Presupuesto').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  const client = (quote?.client?.name || '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  return `Presupuesto-${quoteNumber(quote.number)}-${client || biz}.pdf`;
}

function imgFormat(dataUrl) {
  const m = /^data:image\/(png|jpeg|jpg|webp)/i.exec(dataUrl || '');
  if (!m) return null;
  return m[1].toLowerCase() === 'png' ? 'PNG' : m[1].toLowerCase() === 'webp' ? 'WEBP' : 'JPEG';
}

export function buildQuotePdf(JsPDF, { quote, settings }) {
  const doc = new JsPDF({ unit: 'mm', format: 'a4', compress: true });
  const cur = quote.currency || settings.currency || 'ARS';
  const $ = (n) => money(n, cur);
  const totals = calcQuote(quote, settings);
  const biz = settings.business || {};
  const W = 210, H = 297, M = 16, CW = W - M * 2;
  const FOOT = 20;
  let y = 0;

  const color = (c) => doc.setTextColor(c[0], c[1], c[2]);
  const fill = (c) => doc.setFillColor(c[0], c[1], c[2]);
  const stroke = (c) => doc.setDrawColor(c[0], c[1], c[2]);
  const font = (style = 'normal', size = 10) => { doc.setFont('helvetica', style); doc.setFontSize(size); };
  const text = (t, x, yy, o) => doc.text(String(t ?? ''), x, yy, o);
  const lines = (t, w) => doc.splitTextToSize(String(t ?? ''), w);

  // ------------------------------------------------------------ Encabezado
  fill(INK);
  doc.rect(0, 0, W, 4, 'F');
  y = 18;

  let textX = M;
  if (biz.logo && imgFormat(biz.logo)) {
    try {
      const p = doc.getImageProperties(biz.logo);
      const maxH = 20, maxW = 38;
      const r = Math.min(maxW / p.width, maxH / p.height);
      const w = p.width * r, h = p.height * r;
      doc.addImage(biz.logo, imgFormat(biz.logo), M, y - 6, w, h, undefined, 'FAST');
      textX = M + w + 5;
    } catch { /* logo inválido: se omite */ }
  }
  color(INK); font('bold', 16);
  text(biz.name || 'Mi negocio', textX, y + 1);
  font('normal', 9); color(MUTED);
  let hy = y + 6;
  if (biz.tagline) { text(biz.tagline, textX, hy); hy += 4.5; }
  const contact = [biz.phone, biz.email].filter(Boolean).join('  ·  ');
  if (contact) { text(contact, textX, hy); hy += 4.5; }
  const contact2 = [biz.website, biz.instagram].filter(Boolean).join('  ·  ');
  if (contact2) { text(contact2, textX, hy); hy += 4.5; }

  // Bloque derecho
  color(ACCENT); font('bold', 9);
  text('PRESUPUESTO', W - M, y - 2, { align: 'right' });
  color(INK); font('bold', 20);
  text(`N° ${quoteNumber(quote.number)}`, W - M, y + 6, { align: 'right' });
  font('normal', 9); color(MUTED);
  const issued = quote.createdAt || new Date().toISOString();
  text(`Emisión: ${longDate(issued)}`, W - M, y + 12, { align: 'right' });
  text(`Válido hasta: ${longDate(addDays(issued, quote.validityDays))}`, W - M, y + 16.5, { align: 'right' });

  y = Math.max(hy, y + 20) + 6;
  stroke(LINE); doc.setLineWidth(0.3);
  doc.line(M, y, W - M, y);
  y += 8;

  // ------------------------------------------------------------ Cliente
  const c = quote.client || {};
  color(MUTED); font('bold', 7.5);
  text('PREPARADO PARA', M, y);
  text('RESUMEN', M + CW / 2 + 6, y);
  y += 5.5;
  color(INK); font('bold', 12);
  text(c.name, M, y);
  let cy = y + 5;
  font('normal', 9); color(MUTED);
  for (const v of [c.company, c.phone, c.email].filter(Boolean)) { text(v, M, cy); cy += 4.5; }

  // Resumen a la derecha
  const sx = M + CW / 2 + 6;
  const summary = [
    ['Productos', number(totals.items.length)],
    ['Unidades', number(totals.units)],
    ['Fabricación estimada', quote.fabricationTime || '-'],
  ];
  let sy = y;
  for (const [k, v] of summary) {
    font('normal', 9); color(MUTED); text(k, sx, sy);
    font('bold', 9); color(INK); text(lines(v, 42)[0], W - M, sy, { align: 'right' });
    sy += 5;
  }
  y = Math.max(cy, sy) + 6;

  // ------------------------------------------------------------ Tabla de productos
  const col = { prod: M + 3, qty: M + 118, unit: M + 148, total: W - M - 3 };
  const header = () => {
    fill(INK);
    doc.roundedRect(M, y, CW, 9, 1.5, 1.5, 'F');
    doc.setTextColor(255, 255, 255); font('bold', 8);
    text('PRODUCTO', col.prod, y + 5.8);
    text('CANT.', col.qty, y + 5.8, { align: 'center' });
    text('P. UNITARIO', col.unit, y + 5.8, { align: 'right' });
    text('IMPORTE', col.total, y + 5.8, { align: 'right' });
    y += 9;
  };
  const newPage = () => {
    doc.addPage();
    fill(INK); doc.rect(0, 0, W, 4, 'F');
    y = 16;
  };
  header();

  quote.items.forEach((it, i) => {
    const r = totals.items[i];
    const photo = it.photo && imgFormat(it.photo) ? it.photo : null;
    const thumb = 18;
    const tx = photo ? col.prod + thumb + 4 : col.prod;
    const tw = col.qty - 12 - tx;
    font('bold', 10);
    const nameLines = lines(it.name, tw);
    font('normal', 8.5);
    const descLines = it.description ? lines(it.description, tw) : [];
    const specs = [
      it.materialName && `Material: ${it.materialName}`,
      it.color && `Color: ${it.color}`,
    ].filter(Boolean).join('   ·   ');
    const specLines = specs ? lines(specs, tw) : [];
    const textH = nameLines.length * 4.6 + descLines.length * 3.9 + specLines.length * 3.9 + (descLines.length || specLines.length ? 1.5 : 0);
    const rowH = Math.max(textH, photo ? thumb : 0) + 8;

    if (y + rowH > H - FOOT - 10) { newPage(); header(); }

    if (i % 2 === 1) { fill(SOFT); doc.rect(M, y, CW, rowH, 'F'); }
    const top = y + 5.5;
    if (photo) {
      try {
        const p = doc.getImageProperties(photo);
        const r2 = Math.min(thumb / p.width, thumb / p.height);
        const w = p.width * r2, h = p.height * r2;
        fill([255, 255, 255]); stroke(LINE);
        doc.roundedRect(col.prod, y + 4, thumb, thumb, 1.2, 1.2, 'FD');
        doc.addImage(photo, imgFormat(photo), col.prod + (thumb - w) / 2, y + 4 + (thumb - h) / 2, w, h, undefined, 'FAST');
      } catch { /* foto inválida */ }
    }
    let ty = top;
    font('bold', 10); color(INK);
    for (const l of nameLines) { text(l, tx, ty); ty += 4.6; }
    font('normal', 8.5); color(MUTED);
    for (const l of descLines) { text(l, tx, ty); ty += 3.9; }
    if (specLines.length) {
      ty += 1; color(ACCENT);
      for (const l of specLines) { text(l, tx, ty); ty += 3.9; }
    }
    font('normal', 10); color(INK);
    text(number(r.qty), col.qty, top, { align: 'center' });
    text($(r.unitPrice), col.unit, top, { align: 'right' });
    font('bold', 10);
    text($(r.totalPrice), col.total, top, { align: 'right' });
    y += rowH;
    stroke(LINE); doc.setLineWidth(0.2); doc.line(M, y, W - M, y);
  });

  // ------------------------------------------------------------ Totales
  const totalsH = 14 + (totals.discount > 0 ? 12 : 0) + 16;
  if (y + totalsH > H - FOOT - 6) newPage();
  y += 7;
  const tx0 = M + CW - 82;
  const row = (label, value, opts = {}) => {
    font(opts.bold ? 'bold' : 'normal', 9.5); color(opts.color || MUTED);
    text(label, tx0, y);
    color(opts.color || INK);
    text(value, W - M - 3, y, { align: 'right' });
    y += 6;
  };
  row('Subtotal', $(totals.subtotal));
  if (totals.discount > 0) {
    const d = quote.discount || {};
    const label = d.type === 'percent' ? `Descuento (${number(d.value, 2)}%)` : 'Descuento';
    row(label, `- ${$(totals.discount)}`, { color: ACCENT });
  }
  y += 1;
  fill(INK);
  doc.roundedRect(tx0 - 5, y, 82 + 5, 14, 2, 2, 'F');
  doc.setTextColor(255, 255, 255);
  font('bold', 9); text('TOTAL', tx0, y + 8.8);
  font('bold', 15); text($(totals.total), W - M - 3, y + 9.2, { align: 'right' });
  y += 14 + 10;

  // ------------------------------------------------------------ Condiciones
  const section = (title, body) => {
    if (!body) return;
    font('normal', 9);
    const ls = lines(body, CW);
    const need = 8 + ls.length * 4.4;
    if (y + Math.min(need, 30) > H - FOOT - 4) newPage();
    color(ACCENT); font('bold', 8);
    text(title.toUpperCase(), M, y);
    y += 5;
    font('normal', 9); color(INK);
    for (const l of ls) {
      if (y > H - FOOT - 4) newPage();
      text(l, M, y); y += 4.4;
    }
    y += 5;
  };

  // Datos clave en dos columnas
  if (y + 20 > H - FOOT - 4) newPage();
  fill(SOFT);
  doc.roundedRect(M, y, CW, 16, 2, 2, 'F');
  const kv = [
    ['TIEMPO ESTIMADO DE FABRICACIÓN', quote.fabricationTime || 'A convenir'],
    ['VALIDEZ DEL PRESUPUESTO', `${quote.validityDays} días (hasta el ${longDate(addDays(issued, quote.validityDays))})`],
  ];
  kv.forEach(([k, v], i) => {
    const x = M + 5 + i * (CW / 2);
    color(MUTED); font('bold', 7.5); text(k, x, y + 6);
    color(INK); font('bold', 10); text(lines(v, CW / 2 - 10)[0], x, y + 11.5);
  });
  y += 16 + 9;

  section('Condiciones comerciales', quote.conditions);
  section('Observaciones', quote.notes);

  if (settings.quote?.footer) {
    if (y + 8 > H - FOOT - 4) newPage();
    font('italic', 9.5); color(MUTED);
    text(settings.quote.footer, W / 2, y + 2, { align: 'center' });
  }

  // ------------------------------------------------------------ Pie de página
  const pages = doc.getNumberOfPages();
  const footLine = [biz.name, biz.taxId && `CUIT ${biz.taxId}`, biz.address, biz.phone, biz.email]
    .filter(Boolean).join('  ·  ');
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    stroke(LINE); doc.setLineWidth(0.3);
    doc.line(M, H - 14, W - M, H - 14);
    font('normal', 7.5); color(MUTED);
    text(lines(footLine, CW - 30)[0] || '', M, H - 9);
    text(`Página ${p} de ${pages}`, W - M, H - 9, { align: 'right' });
  }

  doc.setProperties({
    title: `Presupuesto N° ${quoteNumber(quote.number)} - ${c.name || ''}`,
    subject: 'Presupuesto',
    author: biz.name || '',
    creator: 'Presupuestos 3D',
  });
  return doc;
}
