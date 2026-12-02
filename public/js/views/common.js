import { esc, icons } from '../ui.js';
import { money, quoteNumber, relativeDay } from '../format.js';

export const STATUS_LABEL = { pendiente: 'Pendiente', aceptado: 'Aceptado', rechazado: 'Rechazado' };

export function quoteRow(q, currency) {
  return `<a class="list-item" href="#/presupuesto/${q.id}">
    <div class="main">
      <div class="title">${esc(q.clientName)}</div>
      <div class="sub"><span class="qnum">N° ${quoteNumber(q.number)}</span> · ${esc(q.title || 'Sin productos')}</div>
    </div>
    <div class="end">
      <div class="amount">${money(q.total, currency)}</div>
      <div class="sub" style="margin-top:3px"><span class="badge ${q.status}">${STATUS_LABEL[q.status]}</span></div>
    </div>
  </a>`;
}

export function emptyState(title, text, action = '') {
  return `<div class="empty">${icons.doc}<strong>${esc(title)}</strong>${esc(text)}${action ? `<div class="mt2">${action}</div>` : ''}</div>`;
}

export function topbar({ back, title = '', right = '' } = {}) {
  return `<div class="topbar">
    ${back ? `<a class="back" href="${back}">${icons.back}<span>Volver</span></a>` : ''}
    <div class="spacer"></div>${right}
  </div>${title ? `<h1 class="page-title">${esc(title)}</h1>` : ''}`;
}

export { relativeDay };

// ---------------------------------------------------------------- Pedidos y finanzas
export const ORDER_STATUS = {
  en_cola: 'En cola', en_produccion: 'En producción', terminado: 'Terminado', entregado: 'Entregado', cancelado: 'Cancelado',
};
export const TX_LABEL = { ingreso: 'Ingreso', gasto: 'Gasto', inversion: 'Inversión' };
export const TX_CATEGORIES = {
  ingreso: ['Venta', 'Cobro de pedido', 'Otros ingresos'],
  gasto: ['Filamento', 'Repuestos', 'Insumos y packaging', 'Electricidad', 'Envíos', 'Publicidad', 'Servicios y comisiones', 'Impuestos', 'Otros gastos'],
  inversion: ['Impresora', 'Herramientas', 'Equipamiento', 'Mejoras', 'Otras inversiones'],
};
export const PAY_METHODS = ['Transferencia', 'Mercado Pago', 'Efectivo', 'Tarjeta', 'Otro'];

/** Fecha de hoy (YYYY-MM-DD) en Argentina. */
export const todayISO = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);

export function shortDate(ymd) {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' }).replace('.', '');
}

export function dueInfo(o) {
  if (!o.dueDate || ['entregado', 'cancelado'].includes(o.status)) return '';
  const days = Math.round((new Date(o.dueDate + 'T00:00:00') - new Date(todayISO() + 'T00:00:00')) / 86400000);
  if (days < 0) return `<span class="due late">Atrasado ${-days} d</span>`;
  if (days === 0) return '<span class="due soon">Entrega hoy</span>';
  if (days <= 2) return `<span class="due soon">Entrega ${days === 1 ? 'mañana' : 'en 2 días'}</span>`;
  return `<span class="due">Entrega ${shortDate(o.dueDate)}</span>`;
}

export function orderRow(o, currency) {
  const pay = o.status === 'cancelado' ? '' : o.balance > 0
    ? `<span class="pay owe">Debe ${money(o.balance, currency)}</span>`
    : '<span class="pay ok">Pagado</span>';
  return `<a class="list-item" href="#/pedido/${o.id}">
    <div class="main">
      <div class="title">${esc(o.clientName)}</div>
      <div class="sub"><span class="qnum">P-${quoteNumber(o.number)}</span> · ${esc(o.title)}</div>
      <div class="sub" style="margin-top:3px"><span class="badge o-${o.status}">${ORDER_STATUS[o.status]}</span> ${dueInfo(o)}</div>
    </div>
    <div class="end">
      <div class="amount">${money(o.total, currency)}</div>
      <div class="sub" style="margin-top:3px">${pay}</div>
    </div>
  </a>`;
}
