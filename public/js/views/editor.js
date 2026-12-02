// Editor de presupuestos (nuevo y edición) con cálculo en vivo.
import { api } from '../api.js';
import { esc, h, icons, toast, sheet, confirmDialog, readImage, numInput, busy } from '../ui.js';
import { money, number, duration, quoteNumber } from '../format.js';
import { calcQuote, calcItem, defaultItemCosts, num, int } from '../calc.js';
import { getSettings, getMaterials } from '../store.js';
import { go } from '../app.js';

const DRAFT_KEY = 'p3d.draft.new';

function blankQuote(settings) {
  return {
    client: { name: '', phone: '', email: '', company: '' },
    items: [],
    discount: { type: 'percent', value: 0 },
    fabricationTime: settings.quote.fabricationTime,
    validityDays: settings.quote.validityDays,
    conditions: settings.quote.conditions,
    notes: '',
    currency: settings.currency,
  };
}

function blankItem(settings, materials) {
  const m = materials.find((x) => x.name.toUpperCase() === 'PLA') || materials[0];
  return {
    name: '', description: '', photo: null, qty: 1,
    materialId: m?.id ?? null, materialName: m?.name ?? '', color: m?.color ?? '',
    grams: '', printHours: '', printMinutes: '', laborHours: '', laborMinutes: '',
    costs: defaultItemCosts(settings, m),
    useManualPrice: false, manualPrice: '',
  };
}

export async function renderEditor(view, id) {
  const [settings, materials] = await Promise.all([getSettings(), getMaterials()]);
  const editing = !!id;
  let original = null;
  let q;
  let restoredDraft = false;
  if (editing) {
    original = await api(`/quotes/${id}`);
    q = structuredClone(original);
  } else {
    const draft = localStorage.getItem(DRAFT_KEY);
    if (draft) {
      try { q = JSON.parse(draft); restoredDraft = true; } catch { q = null; }
    }
    q ||= blankQuote(settings);
  }
  const cur = () => q.currency || settings.currency;
  const $ = (n) => money(n, cur());
  let dirty = false;

  view.classList.add('has-actionbar');
  view.innerHTML = `
    <div class="topbar">
      <a class="back" href="${editing ? `#/presupuesto/${id}` : '#/'}">${icons.back}<span>${editing ? 'Volver' : 'Inicio'}</span></a>
      <div class="spacer"></div>
    </div>
    <h1 class="page-title">${editing ? `Editar N° ${quoteNumber(original.number)}` : 'Nuevo presupuesto'}</h1>
    ${restoredDraft ? `<div class="banner" data-draft>Recuperamos tu borrador sin guardar.<button type="button" data-discard>Descartar</button></div>` : ''}

    <form novalidate autocomplete="off">
      <div class="section-title"><h2>Cliente</h2></div>
      <div class="card form-group">
        <label class="field"><span>Nombre y apellido <b class="req">*</b></span>
          <input name="client.name" autocomplete="name" autocapitalize="words" enterkeyhint="next" value="${esc(q.client.name)}" placeholder="Ej.: Juan Pérez"></label>
        <label class="field"><span>Teléfono <b class="req">*</b></span>
          <input name="client.phone" type="tel" inputmode="tel" autocomplete="tel" value="${esc(q.client.phone)}" placeholder="Ej.: 11 5555-5555"></label>
        <label class="field"><span>Correo electrónico</span>
          <input name="client.email" type="email" inputmode="email" autocomplete="email" autocapitalize="off" value="${esc(q.client.email)}" placeholder="Opcional"></label>
        <label class="field"><span>Empresa</span>
          <input name="client.company" autocapitalize="words" value="${esc(q.client.company)}" placeholder="Opcional"></label>
      </div>

      <div class="section-title"><h2>Productos</h2></div>
      <div class="card" data-items></div>

      <div class="section-title"><h2>Descuento</h2></div>
      <div class="card form-group">
        <div class="field" style="display:flex;align-items:center;gap:12px">
          <div class="seg" style="flex:none;width:120px" data-disc-type>
            <button type="button" data-v="percent" class="${q.discount.type !== 'amount' ? 'on' : ''}">%</button>
            <button type="button" data-v="amount" class="${q.discount.type === 'amount' ? 'on' : ''}">$</button>
          </div>
          ${numInput('discount.value', q.discount.value || '', 'placeholder="0" aria-label="Valor del descuento"')}
        </div>
      </div>

      <div class="section-title"><h2>Condiciones</h2></div>
      <div class="card form-group">
        <div class="row">
          <label class="field"><span>Tiempo de fabricación</span>
            <input name="fabricationTime" value="${esc(q.fabricationTime)}" placeholder="Ej.: 5 días hábiles"></label>
          <label class="field has-suffix"><span>Validez</span>
            ${numInput('validityDays', q.validityDays)}<span class="suffix">días</span></label>
        </div>
        <label class="field"><span>Condiciones comerciales</span>
          <textarea name="conditions" rows="4">${esc(q.conditions)}</textarea></label>
        <label class="field"><span>Observaciones para el cliente</span>
          <textarea name="notes" rows="2" placeholder="Opcional">${esc(q.notes)}</textarea></label>
      </div>

      <div class="section-title"><h2>Resumen</h2></div>
      <div class="card breakdown" data-summary></div>
    </form>

    <div class="actionbar"><div class="inner">
      <div class="tot"><small>Total</small><strong data-total>$ 0</strong></div>
      <button class="btn accent" data-save style="min-width:140px">${editing ? 'Guardar cambios' : 'Guardar'}</button>
    </div></div>`;

  const form = view.querySelector('form');
  const itemsBox = view.querySelector('[data-items]');

  function readForm() {
    q.client.name = form['client.name'].value.trim();
    q.client.phone = form['client.phone'].value.trim();
    q.client.email = form['client.email'].value.trim();
    q.client.company = form['client.company'].value.trim();
    q.discount.value = form['discount.value'].value;
    q.fabricationTime = form.fabricationTime.value.trim();
    q.validityDays = form.validityDays.value;
    q.conditions = form.conditions.value;
    q.notes = form.notes.value;
  }

  function saveDraft() {
    if (editing) return;
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(q)); } catch { /* sin espacio */ }
  }

  function renderItems() {
    const t = calcQuote(q, settings);
    itemsBox.innerHTML = q.items.map((it, i) => {
      const r = t.items[i];
      const meta = [`${number(r.qty)} u.`, it.materialName, r.grams ? `${number(r.grams, 1)} g` : '', r.printMinutes ? duration(r.printMinutes) : '']
        .filter(Boolean).map(esc).join(' · ');
      return `<div class="item-card" data-i="${i}" role="button" tabindex="0">
        <div class="thumb">${it.photo ? `<img src="${it.photo}" alt="">` : icons.box}</div>
        <div style="flex:1;min-width:0">
          <div style="font-weight:620;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(it.name)}</div>
          <div class="muted" style="font-size:13.5px">${meta}</div>
        </div>
        <div style="text-align:right">
          <div class="num" style="font-weight:650">${$(r.totalPrice)}</div>
          <div class="muted num" style="font-size:12.5px">${$(r.unitPrice)} c/u${r.isManual ? ' · manual' : ''}</div>
        </div>
      </div>`;
    }).join('') + `<button type="button" class="add-item">${icons.plus}Agregar producto</button>`;
    itemsBox.querySelectorAll('[data-i]').forEach((el) => {
      const open = () => editItem(Number(el.dataset.i));
      el.addEventListener('click', open);
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    });
    itemsBox.querySelector('.add-item').addEventListener('click', () => editItem(-1));
    renderSummary();
  }

  function renderSummary() {
    const t = calcQuote(q, settings);
    view.querySelector('[data-total]').textContent = $(t.total);
    view.querySelector('[data-summary]').innerHTML = `
      <div class="line"><span>Subtotal</span><span>${$(t.subtotal)}</span></div>
      <div class="line"><span>Descuento</span><span>${t.discount ? '- ' + $(t.discount) : $(0)}</span></div>
      <div class="line big sep"><span>Total</span><span>${$(t.total)}</span></div>
      <div class="line"><span>Costo de producción</span><span>${$(t.totalCost)}</span></div>
      <div class="line ${t.profit >= 0 ? 'profit' : 'loss'}"><span>Ganancia estimada</span><span>${$(t.profit)}</span></div>`;
  }

  form.addEventListener('input', () => { dirty = true; readForm(); renderSummary(); saveDraft(); });
  form.addEventListener('submit', (e) => e.preventDefault());
  view.querySelectorAll('[data-disc-type] button').forEach((b) => b.addEventListener('click', () => {
    q.discount.type = b.dataset.v;
    view.querySelectorAll('[data-disc-type] button').forEach((x) => x.classList.toggle('on', x === b));
    dirty = true; renderSummary(); saveDraft();
  }));
  view.querySelector('[data-discard]')?.addEventListener('click', async () => {
    if (!(await confirmDialog('Se borrarán los datos del borrador.', { ok: 'Descartar', danger: true }))) return;
    localStorage.removeItem(DRAFT_KEY);
    renderEditor(view);
  });

  // ------------------------------------------------------------ Editor de producto
  function editItem(index) {
    const isNew = index < 0;
    const it = isNew ? blankItem(settings, materials) : structuredClone(q.items[index]);
    const matOptions = materials.map((m) => `<option value="${m.id}" ${m.id === it.materialId ? 'selected' : ''}>${esc(m.name)}${m.color ? ' · ' + esc(m.color) : ''} — ${esc(money(m.pricePerKg, cur(), { decimals: 0 }))}/kg</option>`).join('');
    const otherSelected = !materials.some((m) => m.id === it.materialId);
    const c = it.costs;
    const body = h(`<form novalidate autocomplete="off">
      <div class="card form-group">
        <div class="field">
          <span>Fotografía (opcional)</span>
          <div class="photo-pick">
            <div class="ph" data-ph>${it.photo ? `<img src="${it.photo}" alt="">` : icons.camera}</div>
            <div class="gap" style="grid-auto-flow:column">
              <label class="btn sm" style="margin:0">${it.photo ? 'Cambiar' : 'Agregar foto'}<input type="file" accept="image/*" hidden data-photo></label>
              <button type="button" class="btn sm ghost ${it.photo ? '' : 'hidden'}" data-rmphoto>Quitar</button>
            </div>
          </div>
        </div>
        <label class="field"><span>Nombre del producto <b class="req">*</b></span>
          <input name="name" value="${esc(it.name)}" placeholder="Ej.: Maceta geométrica" autocapitalize="sentences"></label>
        <label class="field"><span>Descripción</span>
          <textarea name="description" rows="2" placeholder="Medidas, terminación, detalles…">${esc(it.description)}</textarea></label>
        <div class="field" style="display:flex;align-items:center;justify-content:space-between">
          <span style="margin:0">Cantidad de unidades</span>
          <div class="stepper"><button type="button" data-step="-1" aria-label="Menos">−</button>${numInput('qty', it.qty)}<button type="button" data-step="1" aria-label="Más">+</button></div>
        </div>
      </div>

      <div class="section-title"><h2>Impresión</h2></div>
      <div class="card form-group">
        <div class="row">
          <label class="field"><span>Material</span>
            <select name="materialId">${matOptions}<option value="" ${otherSelected ? 'selected' : ''}>Otro / sin cargar</option></select></label>
          <label class="field"><span>Color</span><input name="color" value="${esc(it.color)}" placeholder="Ej.: Negro"></label>
        </div>
        <label class="field ${otherSelected ? '' : 'hidden'}" data-matname><span>Nombre del material</span><input name="materialName" value="${esc(it.materialName)}" placeholder="Ej.: PLA Silk"></label>
        <label class="field has-suffix"><span>Peso de impresión (por unidad)</span>${numInput('grams', it.grams, 'placeholder="0"')}<span class="suffix">g</span></label>
        <div class="field"><span>Tiempo de impresión (por unidad)</span>
          <div class="time-inputs">${numInput('printHours', it.printHours, 'placeholder="0" aria-label="Horas"')}<em>h</em>${numInput('printMinutes', it.printMinutes, 'placeholder="0" aria-label="Minutos"')}<em>min</em></div></div>
        <div class="field"><span>Trabajo manual / posprocesado (por unidad)</span>
          <div class="time-inputs">${numInput('laborHours', it.laborHours, 'placeholder="0" aria-label="Horas"')}<em>h</em>${numInput('laborMinutes', it.laborMinutes, 'placeholder="0" aria-label="Minutos"')}<em>min</em></div></div>
      </div>

      <details class="card collapsible mt2" data-costs>
        <summary><span>Costos de producción <span class="d">· editables</span></span></summary>
        <div class="row">
          <label class="field"><span>Filamento ($/kg)</span>${numInput('c.pricePerKg', c.pricePerKg)}</label>
          <label class="field"><span>Ganancia (%)</span>${numInput('c.marginPct', c.marginPct)}</label>
        </div>
        <div class="row">
          <label class="field"><span>Electricidad ($/kWh)</span>${numInput('c.kwhPrice', c.kwhPrice)}</label>
          <label class="field"><span>Consumo impresora (W)</span>${numInput('c.printerWatts', c.printerWatts)}</label>
        </div>
        <div class="row">
          <label class="field"><span>Desgaste ($/h impresión)</span>${numInput('c.wearPerHour', c.wearPerHour)}</label>
          <label class="field"><span>Mano de obra ($/h)</span>${numInput('c.laborPerHour', c.laborPerHour)}</label>
        </div>
        <div class="row">
          <label class="field"><span>Margen por fallas (%)</span>${numInput('c.failurePct', c.failurePct)}</label>
          <label class="field"><span>Otros gastos ($/u.)</span>${numInput('c.extras', c.extras, 'placeholder="Packaging, insertos…"')}</label>
        </div>
      </details>

      <div class="section-title"><h2>Precio</h2></div>
      <div class="card">
        <div class="breakdown" data-bd></div>
        <div class="toggle-row" style="border-top:1px solid var(--line)">
          <div><div class="t">Precio manual</div><div class="d">Ignorar el cálculo y fijar el precio unitario</div></div>
          <label class="switch"><input type="checkbox" name="useManualPrice" ${it.useManualPrice ? 'checked' : ''}><i></i></label>
        </div>
        <label class="field has-suffix ${it.useManualPrice ? '' : 'hidden'}" data-manual style="border-top:1px solid var(--line)">
          <span>Precio unitario manual</span>${numInput('manualPrice', it.manualPrice, 'placeholder="0"')}<span class="suffix">${esc(cur())}</span></label>
      </div>
      ${isNew ? '' : `<button type="button" class="btn danger block mt2" data-del>${icons.trash}Quitar producto</button>`}
    </form>`);

    const s = sheet({
      title: isNew ? 'Nuevo producto' : 'Editar producto', right: 'Listo', full: true,
      content: body,
      onRight: () => {
        read();
        const err = validateItem(it);
        if (err) { toast(err, 'error'); return false; }
        if (isNew) q.items.push(it); else q.items[index] = it;
        dirty = true; renderItems(); saveDraft();
        return true;
      },
    });
    const f = body;

    function read() {
      it.name = f.elements.name.value.trim();
      it.description = f.description.value.trim();
      it.qty = f.qty.value;
      it.color = f.color.value.trim();
      const mid = f.materialId.value;
      const mat = materials.find((m) => String(m.id) === mid);
      it.materialId = mat ? mat.id : null;
      it.materialName = mat ? mat.name : f.materialName.value.trim();
      for (const k of ['grams', 'printHours', 'printMinutes', 'laborHours', 'laborMinutes', 'manualPrice']) it[k] = f[k].value;
      for (const k of Object.keys(it.costs)) if (f['c.' + k]) it.costs[k] = num(f['c.' + k].value);
      it.useManualPrice = f.useManualPrice.checked;
    }

    function renderBd() {
      const r = calcItem(it, { rounding: settings.pricing.rounding });
      f.querySelector('[data-bd]').innerHTML = `
        <div class="line"><span>Material</span><span>${$(r.material)}</span></div>
        <div class="line"><span>Electricidad</span><span>${$(r.electricity)}</span></div>
        <div class="line"><span>Desgaste de impresora</span><span>${$(r.wear)}</span></div>
        <div class="line"><span>Margen por fallas</span><span>${$(r.failure)}</span></div>
        <div class="line"><span>Mano de obra</span><span>${$(r.labor)}</span></div>
        <div class="line"><span>Otros gastos</span><span>${$(r.extras)}</span></div>
        <div class="line sep"><span>Costo unitario</span><span>${$(r.unitCost)}</span></div>
        <div class="line"><span>Precio sugerido (+${number(r.marginPct, 1)}%)</span><span>${$(r.autoUnitPrice)}</span></div>
        <div class="line ${r.unitProfit >= 0 ? 'profit' : 'loss'}"><span>Ganancia por unidad</span><span>${$(r.unitProfit)}</span></div>
        <div class="line big sep"><span>${number(r.qty)} × ${$(r.unitPrice)}</span><span>${$(r.totalPrice)}</span></div>
        ${r.isManual && r.unitProfit < 0 ? '<div class="banner warn mt" style="margin-bottom:0">El precio manual está por debajo del costo.</div>' : ''}`;
    }

    f.addEventListener('input', () => { read(); renderBd(); });
    f.addEventListener('submit', (e) => e.preventDefault());
    f.materialId.addEventListener('change', () => {
      const mat = materials.find((m) => String(m.id) === f.materialId.value);
      f.querySelector('[data-matname]').classList.toggle('hidden', !!mat);
      if (mat) {
        f['c.pricePerKg'].value = String(mat.pricePerKg).replace('.', ',');
        if (mat.color && !f.color.value.trim()) f.color.value = mat.color;
      }
      read(); renderBd();
    });
    f.useManualPrice.addEventListener('change', () => {
      f.querySelector('[data-manual]').classList.toggle('hidden', !f.useManualPrice.checked);
      if (f.useManualPrice.checked && !f.manualPrice.value) {
        f.manualPrice.value = String(calcItem(it, { rounding: settings.pricing.rounding }).autoUnitPrice).replace('.', ',');
        f.manualPrice.focus();
      }
      read(); renderBd();
    });
    f.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
      f.qty.value = Math.max(1, int(f.qty.value, 0) + Number(b.dataset.step));
      read(); renderBd();
    }));
    f.querySelector('[data-photo]').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        it.photo = await readImage(file, { max: 900 });
        f.querySelector('[data-ph]').innerHTML = `<img src="${it.photo}" alt="">`;
        f.querySelector('[data-rmphoto]').classList.remove('hidden');
      } catch (err) { toast(err.message, 'error'); }
    });
    f.querySelector('[data-rmphoto]').addEventListener('click', (e) => {
      it.photo = null;
      f.querySelector('[data-ph]').innerHTML = icons.camera;
      e.target.classList.add('hidden');
    });
    f.querySelector('[data-del]')?.addEventListener('click', async () => {
      if (!(await confirmDialog(`Se quitará «${it.name || 'este producto'}» del presupuesto.`, { ok: 'Quitar', danger: true }))) return;
      q.items.splice(index, 1);
      dirty = true; renderItems(); saveDraft();
      s.close();
    });
    renderBd();
    if (isNew) setTimeout(() => f.elements.name.focus(), 350);
  }

  function validateItem(it) {
    if (!it.name) return 'Ingresá el nombre del producto.';
    if (int(it.qty) < 1) return 'La cantidad debe ser al menos 1.';
    if (it.useManualPrice && !(num(it.manualPrice) > 0)) return 'Ingresá un precio manual mayor a 0.';
    if (!it.useManualPrice && !(num(it.grams) > 0) && !(num(it.printHours) + num(it.printMinutes) > 0) && !(num(it.laborHours) + num(it.laborMinutes) > 0) && !(num(it.costs.extras) > 0)) {
      return 'Cargá el peso, el tiempo de impresión o un precio manual.';
    }
    if (num(it.printMinutes) >= 60 || num(it.laborMinutes) >= 60) return 'Los minutos deben ser menores a 60.';
    return '';
  }

  function validate() {
    form.querySelectorAll('.field.invalid').forEach((x) => x.classList.remove('invalid'));
    const bad = (name, msg) => { form[name].closest('.field').classList.add('invalid'); form[name].focus(); return msg; };
    if (!q.client.name) return bad('client.name', 'Ingresá el nombre del cliente.');
    if (!q.client.phone) return bad('client.phone', 'Ingresá el teléfono del cliente.');
    if (q.client.phone.replace(/\D/g, '').length < 6) return bad('client.phone', 'El teléfono parece incompleto.');
    if (q.client.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q.client.email)) return bad('client.email', 'El correo electrónico no es válido.');
    if (!q.items.length) return 'Agregá al menos un producto.';
    for (const it of q.items) { const e = validateItem(it); if (e) return `${it.name || 'Producto'}: ${e}`; }
    if (q.discount.type === 'percent' && num(q.discount.value) > 100) return bad('discount.value', 'El descuento no puede superar el 100%.');
    if (int(q.validityDays) < 1) return bad('validityDays', 'La validez debe ser de al menos 1 día.');
    return '';
  }

  const saveBtn = view.querySelector('[data-save]');
  saveBtn.addEventListener('click', async () => {
    readForm();
    const err = validate();
    if (err) { toast(err, 'error'); return; }
    busy(saveBtn, true, 'Guardando…');
    try {
      const saved = editing
        ? await api(`/quotes/${id}`, { method: 'PUT', body: q })
        : await api('/quotes', { method: 'POST', body: q });
      if (!editing) localStorage.removeItem(DRAFT_KEY);
      dirty = false;
      toast(editing ? 'Cambios guardados' : `Presupuesto N° ${quoteNumber(saved.number)} guardado`);
      go(`/presupuesto/${saved.id}`);
    } catch (e) {
      toast(e.message, 'error');
      busy(saveBtn, false);
    }
  });

  renderItems();

  const beforeUnload = (e) => { if (dirty && editing) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', beforeUnload);
  return () => window.removeEventListener('beforeunload', beforeUnload);
}
