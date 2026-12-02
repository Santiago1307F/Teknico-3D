import { api } from '../api.js';
import { esc, icons, toast, actionMenu, confirmDialog } from '../ui.js';
import { money, number, longDate, addDays, quoteNumber, duration, date } from '../format.js';
import { calcQuote } from '../calc.js';
import { getSettings } from '../store.js';
import { STATUS_LABEL, topbar } from './common.js';
import { makePdf, downloadPdf, sharePdf, previewPdf, openWhatsAppChat, sendEmail, canShareFiles } from '../share.js';
import { go } from '../app.js';
import { orderFromQuoteSheet } from './orders.js';

export async function renderDetail(view, id) {
  const [quote, settings] = await Promise.all([api(`/quotes/${id}`), getSettings()]);
  const cur = quote.currency || settings.currency;
  const $ = (n) => money(n, cur);
  const t = calcQuote(quote, settings);
  const until = addDays(quote.createdAt, quote.validityDays);
  const expired = quote.status === 'pendiente' && new Date(until) < new Date();
  const c = quote.client;

  view.innerHTML = `
    ${topbar({ back: '#/presupuestos', right: `<button class="icon-btn" data-act="more" aria-label="Más opciones"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg></button>` })}
    <div class="card detail-head">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <span class="qnum" style="font-size:14px">PRESUPUESTO N° ${quoteNumber(quote.number)}</span>
        <span class="badge ${quote.status}" data-badge>${STATUS_LABEL[quote.status]}</span>
      </div>
      <div class="total">${$(t.total)}</div>
      <div class="muted" style="font-size:14.5px">${esc(c.name)}${c.company ? ' · ' + esc(c.company) : ''}</div>
      <div class="muted" style="font-size:13.5px;margin-top:2px">Emitido el ${longDate(quote.createdAt)} · válido hasta el ${longDate(until)}</div>
    </div>
    ${expired ? '<div class="banner warn mt">Este presupuesto está vencido. Podés duplicarlo para emitir uno nuevo con fecha actual.</div>' : ''}

    <div class="section-title"><h2>Estado</h2></div>
    <div class="seg" role="radiogroup" aria-label="Estado">
      ${Object.entries(STATUS_LABEL).map(([k, l]) => `<button role="radio" data-status="${k}" class="${k} ${quote.status === k ? 'on' : ''}" aria-checked="${quote.status === k}">${l}</button>`).join('')}
    </div>

    ${quote.order
      ? `<a class="banner mt" href="#/pedido/${quote.order.id}">${icons.box}<span>Este presupuesto ya es el pedido <b>P-${quoteNumber(quote.order.number)}</b></span><span style="margin-left:auto;color:var(--accent);font-weight:650">Ver ›</span></a>`
      : quote.status === 'pendiente' ? `<button class="btn accent block mt" data-act="order">${icons.box}Crear pedido con seña</button>
        <p class="muted" style="font-size:13px;margin:6px 4px 0;text-align:center">Al marcarlo como <b>Aceptado</b> se crea solo el pedido en cola.</p>` : ''}

    <div class="section-title"><h2>Enviar</h2></div>
    <div class="actions-grid">
      <button class="btn whatsapp" data-act="whatsapp">${icons.whatsapp}WhatsApp</button>
      <button class="btn" data-act="email">${icons.mail}Correo</button>
      <button class="btn" data-act="download">${icons.download}Descargar</button>
      <button class="btn" data-act="preview">${icons.eye}Ver PDF</button>
    </div>

    <div class="section-title"><h2>Cliente</h2></div>
    <div class="card">
      <div class="kv"><span>Nombre</span><span>${esc(c.name)}</span></div>
      ${c.company ? `<div class="kv"><span>Empresa</span><span>${esc(c.company)}</span></div>` : ''}
      <div class="kv"><span>Teléfono</span><span><a href="tel:${esc(c.phone)}" style="color:var(--accent)">${esc(c.phone)}</a></span></div>
      ${c.email ? `<div class="kv"><span>Correo</span><span><a href="mailto:${esc(c.email)}" style="color:var(--accent)">${esc(c.email)}</a></span></div>` : ''}
    </div>

    <div class="section-title"><h2>Productos</h2></div>
    <div class="card">
      ${quote.items.map((it, i) => {
        const r = t.items[i];
        return `<div class="item-card" style="cursor:default">
          <div class="thumb">${it.photo ? `<img src="${it.photo}" alt="">` : icons.box}</div>
          <div class="main" style="flex:1;min-width:0">
            <div class="title" style="font-weight:620">${esc(it.name)}</div>
            <div class="sub muted" style="font-size:13.5px">${number(r.qty)} × ${$(r.unitPrice)}${it.materialName ? ' · ' + esc(it.materialName) : ''}${it.color ? ' ' + esc(it.color) : ''}${r.isManual ? ' · precio manual' : ''}</div>
          </div>
          <div class="amount num" style="font-weight:650">${$(r.totalPrice)}</div>
        </div>`;
      }).join('')}
      <div class="breakdown">
        <div class="line sep"><span>Subtotal</span><span>${$(t.subtotal)}</span></div>
        ${t.discount > 0 ? `<div class="line"><span>Descuento${quote.discount.type === 'percent' ? ` (${number(quote.discount.value, 2)}%)` : ''}</span><span>- ${$(t.discount)}</span></div>` : ''}
        <div class="line big"><span>Total</span><span>${$(t.total)}</span></div>
      </div>
    </div>

    <details class="card collapsible mt">
      <summary><span>Costos y ganancia <span class="d">(uso interno)</span></span></summary>
      <div class="breakdown">
        ${quote.items.map((it, i) => {
          const r = t.items[i];
          return `<div class="line" style="font-weight:600;color:var(--ink)"><span style="color:var(--ink)">${esc(it.name)}</span><span>${number(r.qty)} u.</span></div>
            <div class="line"><span>Material (${number(r.grams, 1)} g)</span><span>${$(r.material)}</span></div>
            <div class="line"><span>Electricidad (${duration(r.printMinutes)})</span><span>${$(r.electricity)}</span></div>
            <div class="line"><span>Desgaste de impresora</span><span>${$(r.wear)}</span></div>
            <div class="line"><span>Margen por fallas</span><span>${$(r.failure)}</span></div>
            <div class="line"><span>Mano de obra (${duration(r.laborMinutes)})</span><span>${$(r.labor)}</span></div>
            <div class="line"><span>Otros gastos</span><span>${$(r.extras)}</span></div>
            <div class="line sep"><span>Costo unitario</span><span>${$(r.unitCost)}</span></div>`;
        }).join('<div style="height:10px"></div>')}
        <div class="line sep" style="margin-top:14px"><span>Costo total</span><span>${$(t.totalCost)}</span></div>
        <div class="line ${t.profit >= 0 ? 'profit' : 'loss'}"><span>Ganancia</span><span>${$(t.profit)}${t.totalCost > 0 ? ` (${number((t.profit / t.totalCost) * 100, 1)}%)` : ''}</span></div>
        <div class="line"><span>Filamento total</span><span>${number(t.grams, 1)} g</span></div>
      </div>
    </details>

    <div class="section-title"><h2>Condiciones</h2></div>
    <div class="card">
      <div class="kv"><span>Fabricación</span><span>${esc(quote.fabricationTime || '-')}</span></div>
      <div class="kv"><span>Validez</span><span>${number(quote.validityDays)} días</span></div>
      ${quote.conditions ? `<div class="kv" style="display:block"><div class="muted" style="margin-bottom:6px">Condiciones comerciales</div><div class="pre">${esc(quote.conditions)}</div></div>` : ''}
      ${quote.notes ? `<div class="kv" style="display:block"><div class="muted" style="margin-bottom:6px">Observaciones</div><div class="pre">${esc(quote.notes)}</div></div>` : ''}
    </div>

    <div class="actions-grid mt2">
      <a class="btn primary" href="#/editar/${quote.id}">${icons.edit}Editar</a>
      <button class="btn" data-act="duplicate">${icons.copy}Duplicar</button>
    </div>
    <p class="muted" style="text-align:center;font-size:12.5px;margin-top:18px">Última modificación: ${date(quote.updatedAt)}</p>`;

  // Generamos el PDF por adelantado para que compartir sea inmediato.
  makePdf(quote, settings).catch(() => {});

  const run = async (fn, okMsg) => {
    try {
      const r = await fn();
      if (r === 'downloaded') toast('PDF descargado');
      else if (okMsg && r !== 'cancel') toast(okMsg);
    } catch (e) { toast(e.message || 'No se pudo completar la acción', 'error'); }
  };

  view.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', async () => {
    const s = b.dataset.status;
    if (s === quote.status) return;
    try {
      const r = await api(`/quotes/${quote.id}/status`, { method: 'PATCH', body: { status: s } });
      if (r.orderCreated) {
        toast(`Aceptado · pedido P-${quoteNumber(r.order.number)} creado en cola`);
        renderDetail(view, id);
        return;
      }
      quote.status = s;
      view.querySelectorAll('[data-status]').forEach((x) => {
        x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b);
      });
      const badge = view.querySelector('[data-badge]');
      badge.className = `badge ${s}`; badge.textContent = STATUS_LABEL[s];
      toast(`Marcado como ${STATUS_LABEL[s].toLowerCase()}`);
    } catch (e) { toast(e.message, 'error'); }
  }));

  async function whatsapp() {
    const { file } = await makePdf(quote, settings);
    const choice = await actionMenu('Enviar por WhatsApp', [
      ...(canShareFiles(file) ? [{ label: 'Enviar el PDF', sub: 'Elegí WhatsApp y el contacto en el menú de compartir', icon: 'share', value: 'pdf' }] : []),
      { label: `Abrir chat con ${c.name.split(' ')[0]}`, sub: `Mensaje con el resumen al ${c.phone}`, icon: 'chat', value: 'chat' },
      ...(!canShareFiles(file) ? [{ label: 'Descargar PDF y abrir chat', sub: 'Adjuntá el PDF descargado en el chat', icon: 'download', value: 'both' }] : []),
    ]);
    if (choice === 'pdf') await run(() => sharePdf(quote, settings));
    if (choice === 'chat') openWhatsAppChat(quote, settings);
    if (choice === 'both') { await run(() => downloadPdf(quote, settings)); openWhatsAppChat(quote, settings); }
  }

  async function email() {
    const { file } = await makePdf(quote, settings);
    const options = [];
    if (canShareFiles(file)) options.push({ label: 'Enviar con el PDF adjunto', sub: 'Elegí Mail u otra app de correo', icon: 'share', value: 'share' });
    else options.push({ label: 'Descargar PDF y redactar correo', sub: 'Adjuntá el PDF descargado', icon: 'download', value: 'both' });
    options.push({ label: 'Solo redactar correo', sub: c.email ? `Para ${c.email}` : 'El cliente no tiene correo cargado', icon: 'mail', value: 'text' });
    const choice = await actionMenu('Enviar por correo', options);
    if (choice === 'share' || choice === 'both') await run(() => sendEmail(quote, settings, { attach: true }));
    if (choice === 'text') await run(() => sendEmail(quote, settings, { attach: false }));
  }

  async function duplicate() {
    if (!(await confirmDialog('Se creará un nuevo presupuesto con los mismos datos, número nuevo y fecha de hoy.', { ok: 'Duplicar', title: 'Duplicar presupuesto' }))) return;
    try {
      const copy = await api(`/quotes/${quote.id}/duplicate`, { method: 'POST' });
      toast(`Creado el N° ${quoteNumber(copy.number)}`);
      go(`/editar/${copy.id}`);
    } catch (e) { toast(e.message, 'error'); }
  }

  async function more() {
    const choice = await actionMenu(`Presupuesto N° ${quoteNumber(quote.number)}`, [
      { label: 'Compartir PDF', sub: 'Menú de compartir del sistema', icon: 'share', value: 'share' },
      { label: 'Editar', icon: 'edit', value: 'edit' },
      { label: 'Duplicar', icon: 'copy', value: 'dup' },
      { label: 'Eliminar', icon: 'trash', value: 'del', danger: true },
    ]);
    if (choice === 'share') await run(() => sharePdf(quote, settings));
    if (choice === 'edit') go(`/editar/${quote.id}`);
    if (choice === 'dup') await duplicate();
    if (choice === 'del') {
      if (!(await confirmDialog(`Se eliminará definitivamente el presupuesto N° ${quoteNumber(quote.number)} de ${c.name}. Esta acción no se puede deshacer.`, { ok: 'Eliminar', danger: true }))) return;
      try { await api(`/quotes/${quote.id}`, { method: 'DELETE' }); toast('Presupuesto eliminado'); go('/presupuestos'); }
      catch (e) { toast(e.message, 'error'); }
    }
  }

  async function order() {
    const o = await orderFromQuoteSheet(quote, t.total, settings);
    if (o?.id) go(`/pedido/${o.id}`);
    else if (o) renderDetail(view, id);
  }

  const acts = {
    whatsapp, email, duplicate, more, order,
    download: () => run(() => downloadPdf(quote, settings)),
    preview: () => run(() => previewPdf(quote, settings)),
  };
  view.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => acts[b.dataset.act]()));
}
