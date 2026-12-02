// Descarga y envío del PDF (WhatsApp, correo, hoja de compartir del sistema).
import { buildQuotePdf, quoteFileName } from './pdf.js';
import { money, longDate, addDays, quoteNumber } from './format.js';
import { calcQuote } from './calc.js';

const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

async function jsPDFReady() {
  for (let i = 0; i < 50 && !window.jspdf; i++) await new Promise((r) => setTimeout(r, 100));
  if (!window.jspdf) throw new Error('No se pudo cargar el generador de PDF.');
  return window.jspdf.jsPDF;
}

// Caché por objeto de presupuesto: así compartir no espera a generar el PDF
// (Safari exige que navigator.share se llame casi inmediatamente tras el toque).
const pdfCache = new WeakMap();

export async function makePdf(quote, settings) {
  const hit = pdfCache.get(quote);
  if (hit && hit.settings === settings) return hit.result;
  const JsPDF = await jsPDFReady();
  const doc = buildQuotePdf(JsPDF, { quote, settings });
  const name = quoteFileName(quote, settings);
  const blob = doc.output('blob');
  const file = new File([blob], name, { type: 'application/pdf' });
  const result = { blob, file, name };
  pdfCache.set(quote, { settings, result });
  return result;
}

export function canShareFiles(file) {
  try { return !!(navigator.canShare && navigator.canShare({ files: [file] })); } catch { return false; }
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Mensaje de texto que acompaña al PDF. */
export function quoteMessage(quote, settings) {
  const t = calcQuote(quote, settings);
  const cur = quote.currency || settings.currency;
  const first = (quote.client?.name || '').split(' ')[0];
  const biz = settings.business?.name || '';
  const until = longDate(addDays(quote.createdAt || new Date().toISOString(), quote.validityDays));
  const lines = [
    `Hola${first ? ' ' + first : ''}! Te comparto el presupuesto N° ${quoteNumber(quote.number)}${biz ? ' de ' + biz : ''}.`,
    '',
    ...quote.items.map((it, i) => `• ${it.name} x${t.items[i].qty}: ${money(t.items[i].totalPrice, cur)}`),
  ];
  if (t.discount > 0) lines.push(`Descuento: -${money(t.discount, cur)}`);
  lines.push(`*Total: ${money(t.total, cur)}*`);
  if (quote.fabricationTime) lines.push(`Tiempo estimado de fabricación: ${quote.fabricationTime}`);
  lines.push(`Válido hasta el ${until}.`, '', '¡Quedo atento a cualquier consulta!');
  return lines.join('\n');
}

/** Normaliza un teléfono argentino para wa.me (549 + área + número). */
export function waPhone(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('54')) {
    d = d.slice(2);
    if (d.startsWith('9')) d = d.slice(1);
  }
  if (d.startsWith('0')) d = d.slice(1);
  // Quita el "15" de celulares escritos a la antigua (ej. 11 15 5555 5555)
  const m = /^(\d{2,4})15(\d{6,8})$/.exec(d);
  if (m && (m[1].length + m[2].length) === 10) d = m[1] + m[2];
  return d.length >= 10 ? '549' + d : d;
}

export async function downloadPdf(quote, settings) {
  const { blob, file, name } = await makePdf(quote, settings);
  // En iPhone la hoja de compartir permite "Guardar en Archivos"; es lo más confiable en la app instalada.
  if (isIOS() && canShareFiles(file)) {
    try { await navigator.share({ files: [file], title: name }); return 'shared'; }
    catch (e) { if (e.name === 'AbortError') return 'cancel'; }
  }
  saveBlob(blob, name);
  return 'downloaded';
}

export async function previewPdf(quote, settings) {
  const win = window.open('', '_blank');
  const { blob, name } = await makePdf(quote, settings);
  if (!win) { saveBlob(blob, name); return 'downloaded'; }
  const url = URL.createObjectURL(blob);
  win.location.href = url;
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
  return 'opened';
}

/** Abre la hoja de compartir del sistema con el PDF (WhatsApp, Mail, AirDrop, etc.). */
export async function sharePdf(quote, settings) {
  const { blob, file, name } = await makePdf(quote, settings);
  if (canShareFiles(file)) {
    try {
      await navigator.share({ files: [file], title: `Presupuesto N° ${quoteNumber(quote.number)}` });
      return 'shared';
    } catch (e) {
      if (e.name === 'AbortError') return 'cancel';
    }
  }
  saveBlob(blob, name);
  return 'downloaded';
}

/** Abre el chat de WhatsApp del cliente con el resumen del presupuesto. */
export function openWhatsAppChat(quote, settings) {
  const phone = waPhone(quote.client?.phone);
  const text = encodeURIComponent(quoteMessage(quote, settings));
  window.open(`https://wa.me/${phone}?text=${text}`, '_blank');
}

/** Correo: con el PDF adjunto (hoja de compartir) o, si no se puede, mailto + descarga. */
export async function sendEmail(quote, settings, { attach = true } = {}) {
  const subject = `Presupuesto N° ${quoteNumber(quote.number)}${settings.business?.name ? ' - ' + settings.business.name : ''}`;
  const body = quoteMessage(quote, settings).replace(/\*/g, '');
  if (attach) {
    const { blob, file, name } = await makePdf(quote, settings);
    if (canShareFiles(file)) {
      try { await navigator.share({ files: [file], title: subject, text: body }); return 'shared'; }
      catch (e) { if (e.name === 'AbortError') return 'cancel'; }
    }
    saveBlob(blob, name);
  }
  const to = encodeURIComponent(quote.client?.email || '');
  window.location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body + (attach ? '\n\n(Adjunto el PDF del presupuesto.)' : ''))}`;
  return 'mailto';
}
