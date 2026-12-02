// Lista de pedidos y formularios para crearlos/editarlos.
import { api } from '../api.js';
import { esc, h, icons, toast, sheet, numInput } from '../ui.js';
import { money, quoteNumber } from '../format.js';
import { num } from '../calc.js';
import { getSettings } from '../store.js';
import { orderRow, emptyState, ORDER_STATUS, PAY_METHODS, todayISO } from './common.js';
import { go } from '../app.js';

export async function renderOrders(view) {
  const settings = await getSettings();
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  let status = qs.get('estado') || 'activos';
  let q = '';
  const chips = [['activos', 'En curso'], ...Object.entries(ORDER_STATUS), ['', 'Todos']];

  view.innerHTML = `
    <div class="topbar"><div class="spacer"></div>
      <button class="btn sm accent" data-new>${icons.plus}Nuevo pedido</button></div>
    <h1 class="page-title">Pedidos</h1>
    <div class="search">${icons.search}<input type="search" placeholder="Buscar cliente, producto o número" aria-label="Buscar"></div>
    <div class="chips">${chips.map(([v, l]) => `<button class="chip ${v === status ? 'active' : ''}" data-status="${v}">${l}</button>`).join('')}</div>
    <div class="results"></div>`;

  const results = view.querySelector('.results');
  let seq = 0;
  async function load() {
    const my = ++seq;
    const p = new URLSearchParams();
    if (status) p.set('status', status);
    if (q) p.set('q', q);
    const list = await api('/orders?' + p);
    if (my !== seq) return;
    const owed = list.filter((o) => o.status !== 'cancelado').reduce((a, o) => a + o.balance, 0);
    results.innerHTML = list.length
      ? `<div class="muted" style="font-size:13.5px;margin:0 4px 8px">${list.length} pedido${list.length === 1 ? '' : 's'}${owed > 0 ? ` · por cobrar ${esc(money(owed, settings.currency, { decimals: 0 }))}` : ''}</div>
         <div class="card list">${list.map((o) => orderRow(o, settings.currency)).join('')}</div>`
      : `<div class="card">${emptyState(q || status !== 'activos' ? 'Sin resultados' : 'No hay pedidos en curso',
          'Creá un pedido desde un presupuesto aceptado o con el botón «Nuevo pedido».')}</div>`;
  }
  const showErr = (e) => { results.innerHTML = `<div class="card">${emptyState('Error', e.message)}</div>`; };
  view.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => {
    status = c.dataset.status;
    view.querySelectorAll('.chip').forEach((x) => x.classList.toggle('active', x === c));
    history.replaceState(null, '', '#/pedidos' + (status ? '?estado=' + status : '?estado='));
    load().catch(showErr);
  }));
  let t;
  view.querySelector('input[type=search]').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => { q = e.target.value.trim(); load().catch(showErr); }, 220);
  });
  view.querySelector('[data-new]').addEventListener('click', async () => {
    const o = await orderFormSheet(null, settings);
    if (o) go(`/pedido/${o.id}`);
  });
  await load();
}

/** Formulario de pedido (nuevo manual o edición). Devuelve el pedido guardado o null. */
export function orderFormSheet(order, settings) {
  const isNew = !order;
  const o = order || { client: { name: '', phone: '', email: '' }, title: '', description: '', total: '', cost: '', dueDate: '', notes: '' };
  const f = h(`<form novalidate autocomplete="off">
    <div class="section-title" style="margin-top:0"><h2>Cliente</h2></div>
    <div class="card form-group">
      <label class="field"><span>Nombre <b class="req">*</b></span><input name="cname" value="${esc(o.client?.name)}" autocapitalize="words"></label>
      <div class="row">
        <label class="field"><span>Teléfono</span><input name="cphone" type="tel" value="${esc(o.client?.phone)}"></label>
        <label class="field"><span>Correo</span><input name="cemail" type="email" autocapitalize="off" value="${esc(o.client?.email)}"></label>
      </div>
    </div>
    <div class="section-title"><h2>Pedido</h2></div>
    <div class="card form-group">
      <label class="field"><span>¿Qué incluye? <b class="req">*</b></span><input name="title" value="${esc(o.title)}" placeholder="Ej.: 50 llaveros con logo"></label>
      <label class="field"><span>Detalle</span><textarea name="description" rows="3">${esc(o.description)}</textarea></label>
      <div class="row">
        <label class="field has-suffix"><span>Total a cobrar <b class="req">*</b></span>${numInput('total', o.total, 'placeholder="0"')}<span class="suffix">${esc(settings.currency)}</span></label>
        <label class="field has-suffix"><span>Costo estimado</span>${numInput('cost', o.cost || '', 'placeholder="0"')}<span class="suffix">${esc(settings.currency)}</span></label>
      </div>
      <label class="field"><span>Fecha de entrega</span><input type="date" name="dueDate" value="${esc(o.dueDate || '')}"></label>
      <label class="field"><span>Notas internas</span><textarea name="notes" rows="2">${esc(o.notes)}</textarea></label>
    </div>
  </form>`);
  const s = sheet({
    title: isNew ? 'Nuevo pedido' : 'Editar pedido', right: 'Guardar', full: true, content: f,
    onRight: async () => {
      const body = {
        client: { name: f.cname.value.trim(), phone: f.cphone.value.trim(), email: f.cemail.value.trim() },
        title: f.elements.title.value.trim(), description: f.description.value.trim(), items: o.items || [],
        total: num(f.total.value), cost: num(f.cost.value), dueDate: f.dueDate.value || null, notes: f.notes.value.trim(),
      };
      if (!body.client.name) { toast('Ingresá el nombre del cliente.', 'error'); return false; }
      if (!body.title) { toast('Describí qué incluye el pedido.', 'error'); return false; }
      if (!(body.total > 0)) { toast('El total debe ser mayor a 0.', 'error'); return false; }
      try {
        const saved = await api(isNew ? '/orders' : `/orders/${o.id}`, { method: isNew ? 'POST' : 'PUT', body });
        toast(isNew ? `Pedido P-${quoteNumber(saved.number)} creado` : 'Pedido actualizado');
        return saved;
      } catch (e) { toast(e.message, 'error'); return false; }
    },
  });
  f.addEventListener('submit', (e) => e.preventDefault());
  return s.done;
}

/** Pasa un presupuesto a pedido: pide fecha de entrega y seña opcional. */
export function orderFromQuoteSheet(quote, total, settings) {
  const f = h(`<form novalidate autocomplete="off">
    <p class="muted" style="margin:0 4px 14px">Presupuesto N° ${quoteNumber(quote.number)} · ${esc(quote.client.name)} · <b style="color:var(--ink)">${esc(money(total, settings.currency))}</b>. Queda marcado como aceptado.</p>
    <div class="card form-group">
      <label class="field"><span>Fecha de entrega</span><input type="date" name="dueDate"></label>
    </div>
    <div class="section-title"><h2>Seña recibida (opcional)</h2></div>
    <div class="card form-group">
      <div class="row">
        <label class="field has-suffix"><span>Monto</span>${numInput('amount', '', 'placeholder="0"')}<span class="suffix">${esc(settings.currency)}</span></label>
        <label class="field"><span>Medio</span><select name="method">${PAY_METHODS.map((m) => `<option>${m}</option>`).join('')}</select></label>
      </div>
      <div class="field"><button type="button" class="btn sm" data-half>Cargar 50% (${esc(money(Math.round(total / 2), settings.currency, { decimals: 0 }))})</button></div>
    </div>
  </form>`);
  f.querySelector('[data-half]').addEventListener('click', () => { f.amount.value = String(Math.round(total / 2)); });
  const s = sheet({
    title: 'Crear pedido', right: 'Crear',
    content: f,
    onRight: async () => {
      const amount = num(f.amount.value);
      if (amount > total) { toast('La seña no puede superar el total.', 'error'); return false; }
      try {
        const o = await api('/orders', {
          method: 'POST',
          body: {
            quoteId: quote.id, dueDate: f.dueDate.value || null,
            deposit: amount > 0 ? { amount, method: f.elements.method.value, date: todayISO() } : null,
          },
        });
        toast(`Pedido P-${quoteNumber(o.number)} creado`);
        return o;
      } catch (e) {
        if (e.status === 409) { toast('Ese presupuesto ya tenía un pedido.'); return { id: null }; }
        toast(e.message, 'error'); return false;
      }
    },
  });
  f.addEventListener('submit', (e) => e.preventDefault());
  return s.done;
}
