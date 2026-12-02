import { api, auth } from '../api.js';
import { esc, icons, toast, confirmDialog, readImage, numInput, busy, sheet } from '../ui.js';
import { getSettings, setSettingsCache, invalidateMaterials } from '../store.js';
import { num, int } from '../calc.js';

export async function renderSettings(view) {
  const [s, authStatus] = await Promise.all([getSettings(true), api('/auth/status').catch(() => ({ required: false }))]);
  const b = s.business;
  let logo = b.logo;
  let dirty = false;

  view.classList.add('has-actionbar');
  view.innerHTML = `
    <div class="topbar"></div>
    <h1 class="page-title">Ajustes</h1>
    <form novalidate autocomplete="off">
      <div class="section-title"><h2>Negocio</h2></div>
      <div class="card form-group">
        <div class="field"><span>Logo</span>
          <div class="photo-pick">
            <div class="ph logo-ph" data-logo>${logo ? `<img src="${logo}" alt="Logo">` : icons.camera}</div>
            <div class="gap" style="grid-auto-flow:column">
              <label class="btn sm" style="margin:0">${logo ? 'Cambiar' : 'Subir logo'}<input type="file" accept="image/png,image/jpeg,image/webp" hidden data-logo-input></label>
              <button type="button" class="btn sm ghost ${logo ? '' : 'hidden'}" data-logo-rm>Quitar</button>
            </div>
          </div>
          <div class="hint">Recomendado: PNG con fondo transparente.</div>
        </div>
        <label class="field"><span>Nombre comercial</span><input name="b.name" value="${esc(b.name)}"></label>
        <label class="field"><span>Eslogan o rubro</span><input name="b.tagline" value="${esc(b.tagline)}" placeholder="Ej.: Impresión 3D a medida"></label>
        <div class="row stack-sm">
          <label class="field"><span>Teléfono</span><input name="b.phone" type="tel" value="${esc(b.phone)}"></label>
          <label class="field"><span>Correo</span><input name="b.email" type="email" autocapitalize="off" value="${esc(b.email)}"></label>
        </div>
        <div class="row stack-sm">
          <label class="field"><span>Sitio web</span><input name="b.website" autocapitalize="off" value="${esc(b.website)}"></label>
          <label class="field"><span>Instagram</span><input name="b.instagram" autocapitalize="off" value="${esc(b.instagram)}" placeholder="@usuario"></label>
        </div>
        <div class="row stack-sm">
          <label class="field"><span>Dirección / ciudad</span><input name="b.address" value="${esc(b.address)}"></label>
          <label class="field"><span>CUIT</span><input name="b.taxId" inputmode="numeric" value="${esc(b.taxId)}" placeholder="Opcional"></label>
        </div>
      </div>

      <div class="section-title"><h2>Costos de producción</h2></div>
      <div class="card form-group">
        <div class="row">
          <label class="field"><span>Filamento por defecto ($/kg)</span>${numInput('c.defaultFilamentPrice', s.costs.defaultFilamentPrice)}</label>
          <label class="field"><span>Electricidad ($/kWh)</span>${numInput('c.kwhPrice', s.costs.kwhPrice)}</label>
        </div>
        <div class="row">
          <label class="field"><span>Consumo impresora (W)</span>${numInput('c.printerWatts', s.costs.printerWatts)}</label>
          <label class="field"><span>Desgaste ($/h impresión)</span>${numInput('c.wearPerHour', s.costs.wearPerHour)}</label>
        </div>
        <div class="row">
          <label class="field"><span>Mano de obra ($/h)</span>${numInput('c.laborPerHour', s.costs.laborPerHour)}</label>
          <label class="field"><span>Margen por fallas (%)</span>${numInput('c.failurePct', s.costs.failurePct)}</label>
        </div>
        <label class="field"><span>Otros gastos por unidad ($)</span>${numInput('c.extrasPerUnit', s.costs.extrasPerUnit)}
          <div class="hint">Packaging, insertos, etiquetas, etc. Se suma a cada unidad.</div></label>
        <div class="field" style="background:var(--surface-2)">
          <span>Calcular desgaste</span>
          <div class="hint" style="margin:0 0 8px">Precio de la impresora ÷ horas de vida útil + mantenimiento por hora.</div>
          <div class="row3" style="gap:8px;display:grid">
            ${numInput('w.price', '', 'placeholder="Impresora $" aria-label="Precio impresora" style="border-bottom:1px solid var(--line)"')}
            ${numInput('w.hours', '', 'placeholder="Vida útil h" aria-label="Horas de vida útil" style="border-bottom:1px solid var(--line)"')}
            ${numInput('w.maint', '', 'placeholder="Manten. $/h" aria-label="Mantenimiento por hora" style="border-bottom:1px solid var(--line)"')}
          </div>
          <button type="button" class="btn sm mt" data-wear>Aplicar al desgaste</button>
        </div>
      </div>

      <div class="section-title"><h2>Precios</h2></div>
      <div class="card form-group">
        <div class="row">
          <label class="field has-suffix"><span>Ganancia predeterminada</span>${numInput('p.marginPct', s.pricing.marginPct)}<span class="suffix">%</span></label>
          <label class="field"><span>Redondear precios a</span>
            <select name="p.rounding">${[[0, 'Sin redondeo'], [10, '$ 10'], [50, '$ 50'], [100, '$ 100'], [500, '$ 500'], [1000, '$ 1.000']]
              .map(([v, l]) => `<option value="${v}" ${Number(s.pricing.rounding) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        </div>
        <label class="field"><span>Moneda</span>
          <select name="currency">
            <option value="ARS" ${s.currency === 'ARS' ? 'selected' : ''}>Peso argentino (ARS)</option>
            <option value="USD" ${s.currency === 'USD' ? 'selected' : ''}>Dólar estadounidense (USD)</option>
          </select></label>
      </div>

      <div class="section-title"><h2>Presupuestos</h2></div>
      <div class="card form-group">
        <div class="row">
          <label class="field has-suffix"><span>Validez predeterminada</span>${numInput('q.validityDays', s.quote.validityDays)}<span class="suffix">días</span></label>
          <label class="field"><span>Próximo número</span>${numInput('nextNumber', s.nextNumber)}</label>
        </div>
        <label class="field"><span>Tiempo de fabricación predeterminado</span><input name="q.fabricationTime" value="${esc(s.quote.fabricationTime)}"></label>
        <label class="field"><span>Condiciones comerciales predeterminadas</span><textarea name="q.conditions" rows="5">${esc(s.quote.conditions)}</textarea></label>
        <label class="field"><span>Mensaje al pie del PDF</span><input name="q.footer" value="${esc(s.quote.footer)}"></label>
      </div>
    </form>

    <div class="section-title"><h2>Datos</h2></div>
    <div class="card menu">
      <button data-act="backup">${icons.backup}<span>Descargar copia de seguridad<small>Todos los presupuestos, materiales y ajustes (.json)</small></span></button>
      <button data-act="restore">${icons.upload}<span>Restaurar copia de seguridad<small>Reemplaza los datos actuales</small></span></button>
      <button data-act="install">${icons.phone}<span>Instalar en el iPhone<small>Agregar a la pantalla de inicio</small></span></button>
      ${authStatus.required ? `<button data-act="logout" class="danger">${icons.logout}<span>Cerrar sesión</span></button>` : ''}
    </div>
    <input type="file" accept="application/json,.json" hidden data-restore-input>
    <p class="muted" style="text-align:center;font-size:12.5px;margin-top:18px">Presupuestos 3D · v1.0</p>

    <div class="actionbar"><div class="inner">
      <div class="tot"><small>Configuración</small><strong style="font-size:16px" data-state>Sin cambios</strong></div>
      <button class="btn accent" data-save style="min-width:140px">Guardar</button>
    </div></div>`;

  const form = view.querySelector('form');
  const E = (n) => form.elements[n];
  const markDirty = () => { dirty = true; view.querySelector('[data-state]').textContent = 'Cambios sin guardar'; };
  form.addEventListener('input', markDirty);
  form.addEventListener('submit', (e) => e.preventDefault());

  view.querySelector('[data-logo-input]').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      logo = await readImage(file, { max: 600, type: file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', quality: 0.9 });
      view.querySelector('[data-logo]').innerHTML = `<img src="${logo}" alt="Logo">`;
      view.querySelector('[data-logo-rm]').classList.remove('hidden');
      markDirty();
    } catch (err) { toast(err.message, 'error'); }
  });
  view.querySelector('[data-logo-rm]').addEventListener('click', (e) => {
    logo = null;
    view.querySelector('[data-logo]').innerHTML = icons.camera;
    e.target.classList.add('hidden');
    markDirty();
  });
  view.querySelector('[data-wear]').addEventListener('click', () => {
    const price = num(E('w.price').value), hours = num(E('w.hours').value), maint = num(E('w.maint').value);
    if (!(price > 0 && hours > 0)) { toast('Completá el precio de la impresora y las horas de vida útil.', 'error'); return; }
    E('c.wearPerHour').value = String(Math.round((price / hours + maint) * 100) / 100).replace('.', ',');
    markDirty();
    toast('Desgaste calculado. Recordá guardar.');
  });

  const saveBtn = view.querySelector('[data-save]');
  saveBtn.addEventListener('click', async () => {
    const body = {
      business: {
        logo,
        name: E('b.name').value.trim(), tagline: E('b.tagline').value.trim(), phone: E('b.phone').value.trim(),
        email: E('b.email').value.trim(), website: E('b.website').value.trim(), instagram: E('b.instagram').value.trim(),
        address: E('b.address').value.trim(), taxId: E('b.taxId').value.trim(),
      },
      currency: E('currency').value,
      costs: Object.fromEntries(['defaultFilamentPrice', 'kwhPrice', 'printerWatts', 'wearPerHour', 'laborPerHour', 'failurePct', 'extrasPerUnit']
        .map((k) => [k, num(E('c.' + k).value)])),
      pricing: { marginPct: num(E('p.marginPct').value), rounding: Number(E('p.rounding').value) },
      quote: {
        validityDays: int(E('q.validityDays').value, 1), fabricationTime: E('q.fabricationTime').value.trim(),
        conditions: E('q.conditions').value, footer: E('q.footer').value.trim(),
      },
      nextNumber: int(E('nextNumber').value, 1),
    };
    if (!body.business.name) { toast('Ingresá el nombre comercial.', 'error'); return; }
    if (body.business.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.business.email)) { toast('El correo del negocio no es válido.', 'error'); return; }
    if (body.costs.failurePct > 100) { toast('El margen por fallas no puede superar el 100%.', 'error'); return; }
    busy(saveBtn, true, 'Guardando…');
    try {
      const saved = await api('/settings', { method: 'PUT', body });
      setSettingsCache(saved);
      dirty = false;
      view.querySelector('[data-state]').textContent = 'Guardado';
      toast('Ajustes guardados');
    } catch (e) { toast(e.message, 'error'); }
    busy(saveBtn, false);
  });

  // Copias de seguridad
  const restoreInput = view.querySelector('[data-restore-input]');
  const acts = {
    async backup() {
      try {
        const data = await api('/backup');
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const name = `presupuestos-backup-${new Date().toISOString().slice(0, 10)}.json`;
        const file = new File([blob], name, { type: 'application/json' });
        if (navigator.canShare?.({ files: [file] }) && /iP(hone|ad)/.test(navigator.userAgent)) {
          try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
        }
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        toast('Copia descargada');
      } catch (e) { toast(e.message, 'error'); }
    },
    restore() { restoreInput.click(); },
    install() {
      sheet({ title: 'Instalar en el iPhone', left: '', right: 'Listo', content: `
        <div class="card pad" style="line-height:1.6">
          <ol style="margin:0;padding-left:20px">
            <li>Abrí esta app en <b>Safari</b> (la dirección web de tu servidor).</li>
            <li>Tocá el botón <b>Compartir</b> (el cuadrado con la flecha hacia arriba).</li>
            <li>Elegí <b>Agregar a pantalla de inicio</b> y confirmá con <b>Agregar</b>.</li>
          </ol>
          <p class="muted" style="margin:12px 0 0;font-size:14px">La app se abrirá a pantalla completa, como una aplicación nativa. Tus datos se guardan en el servidor, así que podés usarla también desde la computadora con la misma dirección.</p>
        </div>` });
    },
    async logout() {
      if (!(await confirmDialog('Vas a tener que ingresar la contraseña de nuevo.', { ok: 'Cerrar sesión', danger: true }))) return;
      auth.token = '';
      location.reload();
    },
  };
  view.querySelectorAll('.menu [data-act]').forEach((btn) => btn.addEventListener('click', () => acts[btn.dataset.act]()));
  restoreInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); } catch { toast('El archivo no es válido.', 'error'); return; }
    const n = Array.isArray(data.quotes) ? data.quotes.length : 0;
    if (!(await confirmDialog(`Se reemplazarán TODOS los datos actuales por los de la copia (${n} presupuestos). Antes se guarda una copia automática en el servidor.`, { ok: 'Restaurar', danger: true, title: 'Restaurar copia' }))) return;
    try {
      await api('/restore', { method: 'POST', body: data });
      invalidateMaterials(); await getSettings(true);
      toast('Datos restaurados');
      renderSettings(view);
    } catch (err) { toast(err.message, 'error'); }
  });

  const beforeUnload = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', beforeUnload);
  return () => window.removeEventListener('beforeunload', beforeUnload);
}
