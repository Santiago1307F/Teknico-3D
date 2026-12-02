// Detalle de un pedido: estado, cobros, saldo y datos.
import { api } from '../api.js';
import { esc, h, icons, toast, sheet, actionMenu, confirmDialog, numInput } from '../ui.js';
import { money, number, quoteNumber } from '../format.js';
import { num } from '../calc.js';
import { getSettings } from '../store.js';
import { ORDER_STATUS, PAY_METHODS, topbar, todayISO, shortDate, dueInfo } from './common.js';
import { orderFormSheet } from './orders.js';
import { waPhone } from '../share.js';
import { go } from '../app.js';

export async function renderOrderDetail(view, id) {
  const [o, settings] = await Promise.all([api(`/orders/${id}`), getSettings()]);
  const $ = (n) => money(n, settings.currency);
  const pct = o.total > 0 ? Math.min(100, (o.paid / o.total) * 100) : 0;
  const profit = o.total - (o.cost || 0);
  const c = o.client || {};

  view.innerHTML = `
    ${topbar({ back: '#/pedidos', right: `<button class="icon-btn" data-act="more" aria-label="Más opciones"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg></button>` })}
    <div class="card detail-head">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <span class="qnum" style="font-size:14px">PEDIDO P-${quoteNumber(o.number)}</span>
        <span class="badge o-${o.status}">${ORDER_STATUS[o.status]}</span>
      </div>
      <div class="total">${$(o.total)}</div>
      <div style="font-weight:600">${esc(o.title)}</div>
      <div class="muted" style="font-size:14.5px">${esc(c.name)}${o.dueDate && ['entregado', 'cancelado'].includes(o.status) ? ` · entrega ${shortDate(o.dueDate)}` : ''} ${dueInfo(o)}</div>
    </div>

    <div class="section-title"><h2>Estado</h2></div>
    <div class="chips wrap">
      ${Object.entries(ORDER_STATUS).map(([k, l]) => `<button class="chip ${o.status === k ? 'active' : ''}" data-status="${k}">${l}</button>`).join('')}
    </div>

    <div class="section-title"><h2>Cobros</h2></div>
    <div class="card">
      <div class="breakdown">
        <div class="line"><span>Total</span><span>${$(o.total)}</span></div>
        <div class="line"><span>Cobrado</span><span class="amt-in">${$(o.paid)}</span></div>
        <div class="line sep"><span>Saldo pendiente</span><span class="${o.balance > 0 ? 'amt-out' : 'amt-in'}">${$(o.balance)}</span></div>
        <div class="progress" style="margin:8px 0 4px"><i style="width:${pct}%"></i></div>
      </div>
      ${o.payments.length ? `<div style="border-top:1px solid var(--line)">${o.payments.map((p) => `
        <div class="list-item" data-pay="${p.id}" style="min-height:56px">
          <div class="tx-icon ingreso">$</div>
          <div class="main"><div class="title">${$(p.amount)}</div><div class="sub">${shortDate(p.date)}${p.method ? ' · ' + esc(p.method) : ''}</div></div>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="var(--muted)" stroke-width="2"><path d="m9 18 6-6-6-6"/></svg>
        </div>`).join('')}</div>` : ''}
      ${o.status !== 'cancelado' ? `<button class="add-item" data-act="pay" style="border-top:1px solid var(--line)">${icons.plus}Registrar cobro</button>` : ''}
    </div>

    <div class="section-title"><h2>Detalle</h2></div>
    <div class="card">
      ${o.description ? `<div class="kv" style="display:block"><div class="pre">${esc(o.description)}</div></div>` : ''}
      ${o.cost ? `<div class="kv"><span>Costo estimado</span><span>${$(o.cost)}</span></div>
        <div class="kv"><span>Ganancia estimada</span><span class="${profit >= 0 ? 'amt-in' : 'amt-out'}">${$(profit)} (${number(o.cost > 0 ? (profit / o.cost) * 100 : 0, 0)}%)</span></div>` : ''}
      ${o.quoteId ? `<a class="kv" href="#/presupuesto/${o.quoteId}"><span>Presupuesto</span><span style="color:var(--accent)">N° ${quoteNumber(o.quoteNumber)} ›</span></a>` : ''}
      ${o.notes ? `<div class="kv" style="display:block"><div class="muted" style="margin-bottom:6px">Notas</div><div class="pre">${esc(o.notes)}</div></div>` : ''}
      ${o.deliveredAt ? `<div class="kv"><span>Entregado</span><span>${shortDate(o.deliveredAt)}</span></div>` : ''}
    </div>

    <div class="section-title"><h2>Cliente</h2></div>
    <div class="card">
      <div class="kv"><span>Nombre</span><span>${esc(c.name)}</span></div>
      ${c.phone ? `<div class="kv"><span>Teléfono</span><span><a href="tel:${esc(c.phone)}" style="color:var(--accent)">${esc(c.phone)}</a></span></div>` : ''}
      ${c.email ? `<div class="kv"><span>Correo</span><span><a href="mailto:${esc(c.email)}" style="color:var(--accent)">${esc(c.email)}</a></span></div>` : ''}
    </div>

    <div class="actions-grid mt2">
      ${c.phone ? `<button class="btn whatsapp" data-act="wa">${icons.whatsapp}Avisar</button>` : ''}
      <button class="btn ${c.phone ? '' : 'full'}" data-act="edit">${icons.edit}Editar</button>
    </div>`;

  const reload = () => renderOrderDetail(view, id);

  view.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', async () => {
    const s = b.dataset.status;
    if (s === o.status) return;
    if (s === 'cancelado' && !(await confirmDialog('El pedido deja de contar como saldo por cobrar. Los cobros ya registrados se mantienen.', { ok: 'Cancelar pedido', danger: true }))) return;
    try {
      await api(`/orders/${o.id}/status`, { method: 'PATCH', body: { status: s } });
      toast(`Pedido ${ORDER_STATUS[s].toLowerCase()}`);
      if (s === 'entregado' && o.balance > 0) toast(`Entregado con saldo pendiente de ${$(o.balance)}`);
      reload();
    } catch (e) { toast(e.message, 'error'); }
  }));

  view.querySelectorAll('[data-pay]').forEach((el) => el.addEventListener('click', async () => {
    const p = o.payments.find((x) => x.id === Number(el.dataset.pay));
    const ch = await actionMenu(`Cobro de ${$(p.amount)}`, [{ label: 'Eliminar cobro', icon: 'trash', danger: true, value: 'del' }]);
    if (ch !== 'del') return;
    if (!(await confirmDialog(`Se eliminará el cobro de ${$(p.amount)} del ${shortDate(p.date)}.`, { ok: 'Eliminar', danger: true }))) return;
    try { await api(`/transactions/${p.id}`, { method: 'DELETE' }); toast('Cobro eliminado'); reload(); }
    catch (e) { toast(e.message, 'error'); }
  }));

  async function pay() {
    const f = h(`<form novalidate autocomplete="off">
      <div class="card form-group">
        <label class="field has-suffix"><span>Monto <b class="req">*</b></span>${numInput('amount', o.balance || '', 'placeholder="0"')}<span class="suffix">${esc(settings.currency)}</span></label>
        <div class="row">
          <label class="field"><span>Fecha</span><input type="date" name="date" value="${todayISO()}"></label>
          <label class="field"><span>Medio</span><select name="method">${PAY_METHODS.map((m) => `<option>${m}</option>`).join('')}</select></label>
        </div>
      </div>
      <p class="muted" style="font-size:13.5px;margin:10px 4px 0">Saldo pendiente: ${esc($(o.balance))}. El cobro se suma automáticamente a los ingresos en Finanzas.</p>
    </form>`);
    f.addEventListener('submit', (e) => e.preventDefault());
    const r = await sheet({
      title: 'Registrar cobro', right: 'Guardar', content: f,
      onRight: async () => {
        const amount = num(f.amount.value);
        if (!(amount > 0)) { toast('Ingresá un monto mayor a 0.', 'error'); return false; }
        if (amount > o.balance + 0.01 && !(await confirmDialog(`El monto supera el saldo pendiente (${$(o.balance)}). ¿Registrarlo igual?`, { ok: 'Registrar' }))) return false;
        try {
          await api(`/orders/${o.id}/payments`, { method: 'POST', body: { amount, date: f.date.value, method: f.elements.method.value } });
          return true;
        } catch (e) { toast(e.message, 'error'); return false; }
      },
    }).done;
    if (r) { toast('Cobro registrado'); reload(); }
  }

  function whatsapp() {
    const first = (c.name || '').split(' ')[0];
    const msgs = {
      en_cola: `Hola ${first}! Recibimos tu pedido "${o.title}" y ya está en la cola de producción.`,
      en_produccion: `Hola ${first}! Tu pedido "${o.title}" ya se está imprimiendo.`,
      terminado: `Hola ${first}! Tu pedido "${o.title}" está listo para retirar/entregar.`,
      entregado: `Hola ${first}! Gracias por tu compra. Cualquier cosa que necesites, quedo a disposición.`,
      cancelado: `Hola ${first}! Te escribo por tu pedido "${o.title}".`,
    };
    let text = msgs[o.status];
    if (o.balance > 0 && o.status !== 'cancelado') text += ` Saldo pendiente: ${$(o.balance)}.`;
    text += `\n\n${settings.business.name}`;
    window.open(`https://wa.me/${waPhone(c.phone)}?text=${encodeURIComponent(text)}`, '_blank');
  }

  async function more() {
    const ch = await actionMenu(`Pedido P-${quoteNumber(o.number)}`, [
      { label: 'Editar', icon: 'edit', value: 'edit' },
      { label: 'Eliminar pedido', sub: 'También borra sus cobros', icon: 'trash', danger: true, value: 'del' },
    ]);
    if (ch === 'edit') edit();
    if (ch === 'del') {
      if (!(await confirmDialog(`Se eliminará el pedido P-${quoteNumber(o.number)} y sus ${o.payments.length} cobro(s) registrados. No se puede deshacer.`, { ok: 'Eliminar', danger: true }))) return;
      try { await api(`/orders/${o.id}`, { method: 'DELETE' }); toast('Pedido eliminado'); go('/pedidos'); }
      catch (e) { toast(e.message, 'error'); }
    }
  }

  async function edit() {
    const saved = await orderFormSheet(o, settings);
    if (saved) reload();
  }

  const acts = { pay, wa: whatsapp, edit, more };
  view.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => acts[b.dataset.act]()));
}
