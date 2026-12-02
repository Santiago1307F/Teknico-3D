import { api } from '../api.js';
import { esc, h, icons, toast, sheet, confirmDialog, numInput } from '../ui.js';
import { money, date } from '../format.js';
import { getSettings, getMaterials, invalidateMaterials } from '../store.js';
import { num } from '../calc.js';

const TYPES = ['PLA', 'PLA+', 'PETG', 'ABS', 'ASA', 'TPU', 'Nylon', 'PC', 'Resina', 'Otro'];

export async function renderMaterials(view) {
  const [settings, materials] = await Promise.all([getSettings(), getMaterials(true)]);
  const cur = settings.currency;

  view.innerHTML = `
    <div class="topbar"><div class="spacer"></div>
      <button class="btn sm accent" data-add>${icons.plus}Agregar</button></div>
    <h1 class="page-title">Materiales</h1>
    <p class="page-sub">Precios por kilogramo de tus filamentos. Al elegir un material en un presupuesto se usa este precio.</p>
    <div class="card list">
      ${materials.length ? materials.map((m) => `
        <div class="list-item" data-id="${m.id}" role="button" tabindex="0">
          <div class="thumb" style="width:42px;height:42px;border-radius:12px;background:var(--accent-soft);display:grid;place-items:center;flex:none">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="var(--accent)" stroke-width="1.8"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/></svg>
          </div>
          <div class="main">
            <div class="title">${esc(m.name)}</div>
            <div class="sub">${esc([m.type !== m.name ? m.type : '', m.brand, m.color].filter(Boolean).join(' · ') || 'Actualizado ' + date(m.updatedAt))}</div>
          </div>
          <div class="end"><div class="amount">${money(m.pricePerKg, cur, { decimals: 0 })}</div><div class="sub">por kg</div></div>
        </div>`).join('')
      : `<div class="empty">${icons.spool}<strong>Sin materiales</strong>Agregá tus filamentos y sus precios.</div>`}
    </div>`;

  view.querySelector('[data-add]').addEventListener('click', () => edit(null));
  view.querySelectorAll('[data-id]').forEach((el) => el.addEventListener('click', () => edit(materials.find((m) => m.id === Number(el.dataset.id)))));

  function edit(m) {
    const isNew = !m;
    m ||= { name: '', type: 'PLA', brand: '', color: '', pricePerKg: '', notes: '' };
    const f = h(`<form novalidate autocomplete="off">
      <div class="card form-group">
        <label class="field"><span>Nombre <b class="req">*</b></span><input name="mname" value="${esc(m.name)}" placeholder="Ej.: PLA Grilon3 Negro"></label>
        <div class="row">
          <label class="field"><span>Tipo</span><select name="type">${TYPES.map((t) => `<option ${t === m.type ? 'selected' : ''}>${t}</option>`).join('')}${m.type && !TYPES.includes(m.type) ? `<option selected>${esc(m.type)}</option>` : ''}</select></label>
          <label class="field has-suffix"><span>Precio por kg <b class="req">*</b></span>${numInput('pricePerKg', m.pricePerKg, 'placeholder="0"')}<span class="suffix">${esc(cur)}</span></label>
        </div>
        <div class="row">
          <label class="field"><span>Marca</span><input name="brand" value="${esc(m.brand)}" placeholder="Opcional"></label>
          <label class="field"><span>Color</span><input name="color" value="${esc(m.color)}" placeholder="Opcional"></label>
        </div>
        <label class="field"><span>Notas</span><textarea name="notes" rows="2" placeholder="Proveedor, temperatura, etc.">${esc(m.notes)}</textarea></label>
      </div>
      ${isNew ? '' : `<button type="button" class="btn danger block mt2" data-del>${icons.trash}Eliminar material</button>`}
    </form>`);
    const s = sheet({
      title: isNew ? 'Nuevo material' : 'Editar material', right: 'Guardar', content: f,
      onRight: async () => {
        const body = {
          name: f.mname.value.trim(), type: f.type.value, brand: f.brand.value.trim(),
          color: f.color.value.trim(), pricePerKg: num(f.pricePerKg.value), notes: f.notes.value.trim(),
        };
        if (!body.name) { toast('Ingresá el nombre del material.', 'error'); return false; }
        if (!(body.pricePerKg > 0)) { toast('El precio por kg debe ser mayor a 0.', 'error'); return false; }
        try {
          await api(isNew ? '/materials' : `/materials/${m.id}`, { method: isNew ? 'POST' : 'PUT', body });
          invalidateMaterials();
          toast(isNew ? 'Material agregado' : 'Material actualizado');
          setTimeout(() => renderMaterials(view), 0);
          return true;
        } catch (e) { toast(e.message, 'error'); return false; }
      },
    });
    f.addEventListener('submit', (e) => e.preventDefault());
    f.querySelector('[data-del]')?.addEventListener('click', async () => {
      if (!(await confirmDialog(`Se eliminará «${m.name}». Los presupuestos ya guardados no cambian.`, { ok: 'Eliminar', danger: true }))) return;
      try {
        await api(`/materials/${m.id}`, { method: 'DELETE' });
        invalidateMaterials(); s.close(); toast('Material eliminado'); renderMaterials(view);
      } catch (e) { toast(e.message, 'error'); }
    });
    if (isNew) setTimeout(() => f.mname.focus(), 350);
  }
}
