// Formateo de montos, fechas y tiempos (es-AR).

const fmtCache = new Map();
export function money(n, currency = 'ARS', { decimals } = {}) {
  const v = Number(n) || 0;
  const d = decimals ?? (Math.abs(v % 1) > 0.004 ? 2 : 0);
  const key = `${currency}|${d}`;
  if (!fmtCache.has(key)) {
    fmtCache.set(key, new Intl.NumberFormat('es-AR', {
      style: 'currency', currency, minimumFractionDigits: d, maximumFractionDigits: d,
    }));
  }
  // Espacios normales (los PDF y algunos teclados no manejan bien los espacios finos)
  let s = fmtCache.get(key).format(v).replace(/[  ]/g, ' ');
  if (currency === 'USD') s = s.replace(/^US\$\s?/, 'US$ ');
  return s;
}

export function number(n, decimals = 0) {
  return new Intl.NumberFormat('es-AR', { maximumFractionDigits: decimals }).format(Number(n) || 0);
}

export function date(iso, opts = { day: '2-digit', month: '2-digit', year: 'numeric' }) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('es-AR', { ...opts, timeZone: 'America/Argentina/Buenos_Aires' });
}

export function longDate(iso) {
  return date(iso, { day: 'numeric', month: 'long', year: 'numeric' });
}

export function addDays(iso, days) {
  const d = new Date(iso);
  d.setDate(d.getDate() + Number(days || 0));
  return d.toISOString();
}

export function duration(minutes) {
  const m = Math.round(Number(minutes) || 0);
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} min`;
  return r ? `${h} h ${r} min` : `${h} h`;
}

export function quoteNumber(n) {
  return String(n || 0).padStart(4, '0');
}

export function relativeDay(iso) {
  const d = new Date(iso);
  const today = new Date();
  const diff = Math.floor((new Date(today.toDateString()) - new Date(d.toDateString())) / 86400000);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Ayer';
  if (diff < 7) return `Hace ${diff} días`;
  return date(iso);
}
