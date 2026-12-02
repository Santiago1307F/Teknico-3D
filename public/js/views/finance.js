// Finanzas: ingresos, gastos, inversiones y recupero.
import { api } from '../api.js';
import { esc, h, icons, toast, sheet, confirmDialog, numInput } from '../ui.js';
import { money, number } from '../format.js';
import { num } from '../calc.js';
import { getSettings } from '../store.js';
import { TX_LABEL, TX_CATEGORIES, PAY_METHODS, todayISO, shortDate } from './common.js';
import { go } from '../app.js';

const monthName = (ym, opts = { month: 'long', year: 'numeric' }) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('es-AR', opts);
};
const shiftMonth = (ym, d) => {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(y, m - 1 + d, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
};

export async function renderFinance(view) {
  const settings = await getSettings();
  const $ = (n, o) => money(n, settings.currency, o);
  const $0 = (n) => $(n, { decimals: 0 });
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  let month = /^\d{4}-\d{2}$/.test(qs.get('mes') || '') ? qs.get('mes') : todayISO().slice(0, 7);
  let filter = '';

  async function render() {
    const [f, txs] = await Promise.all([api(`/finance?month=${month}`), api(`/transactions?month=${month}`)]);
    const t = f.totals;
    const recovery = t.recoveryPct == null ? null : Math.max(0, t.recoveryPct);
    const last = [];
    for (let i = 5; i >= 0; i--) {
      const ym = shiftMonth(month, -i);
      last.push(f.months.find((x) => x.month === ym) || { month: ym, ingreso: 0, gasto: 0 });
    }
    const maxBar = Math.max(1, ...last.map((x) => Math.max(x.ingreso, x.gasto)));
    const cats = f.byCategory.filter((c) => c.type !== 'ingreso' || c.category !== '');
    const shown = filter ? txs.filter((x) => x.type === filter) : txs;

    view.innerHTML = `
      <div class="topbar"><div class="spacer"></div>
        <button class="btn sm accent" data-add>${icons.plus}Movimiento</button></div>
      <h1 class="page-title">Finanzas</h1>
      <div class="month-nav">
        <button class="icon-btn" data-m="-1" aria-label="Mes anterior">${icons.back}</button>
        <strong>${esc(monthName(month).replace(/^./, (c) => c.toUpperCase()))}</strong>
        <button class="icon-btn" data-m="1" aria-label="Mes siguiente">${icons.chev}</button>
      </div>

      <div class="stats">
        <div class="card stat wide">
          <div class="label">Resultado del mes <span class="muted" style="font-weight:450">(ingresos − gastos)</span></div>
          <div class="value num ${f.result >= 0 ? 'pos' : 'neg'}">${$0(f.result)}</div>
          <div class="foot">Sin contar inversiones${f.investments ? ` · invertido este mes ${$0(f.investments)}` : ''}</div>
        </div>
        <div class="card stat"><div class="label"><span class="dot aceptado"></span>Ingresos</div><div class="value sm num">${$0(f.income)}</div></div>
        <div class="card stat"><div class="label"><span class="dot rechazado"></span>Gastos</div><div class="value sm num">${$0(f.expenses)}</div></div>
      </div>

      <div class="card mt">
        <div class="bars">${last.map((x) => `<div class="col"><i class="in" style="height:${(x.ingreso / maxBar) * 100}%"></i><i class="out" style="height:${(x.gasto / maxBar) * 100}%"></i></div>`).join('')}</div>
        <div class="bars-labels">${last.map((x) => `<span style="${x.month === month ? 'color:var(--ink);font-weight:650' : ''}">${esc(monthName(x.month, { month: 'short' }).replace('.', ''))}</span>`).join('')}</div>
        <div class="legend"><span>Ingresos</span><span class="out">Gastos</span></div>
      </div>

      <div class="section-title"><h2>Inversión y recupero</h2></div>
      <div class="card">
        <div class="breakdown">
          <div class="line"><span>Total invertido</span><span class="amt-inv">${$0(t.investments)}</span></div>
          <div class="line"><span>Ganancia acumulada (ingresos − gastos)</span><span class="${t.operatingProfit >= 0 ? 'amt-in' : 'amt-out'}">${$0(t.operatingProfit)}</span></div>
          ${recovery != null ? `
            <div class="line sep"><span>Inversión recuperada</span><span>${number(Math.min(recovery, 999), 1)}%</span></div>
            <div class="progress accent" style="margin:6px 0 4px"><i style="width:${Math.min(100, recovery)}%"></i></div>
            <div class="muted" style="font-size:13px;margin-top:6px">${t.net >= 0 ? `Ya recuperaste toda la inversión y llevás ${$0(t.net)} de ganancia neta.` : `Faltan ${$0(-t.net)} para recuperar lo invertido.`}</div>`
            : '<div class="muted" style="font-size:13.5px;padding-top:6px">Registrá tus inversiones (impresoras, herramientas) para ver cuánto llevás recuperado.</div>'}
        </div>
      </div>
      <a class="card list-item mt" href="#/pedidos?estado=activos" style="border-radius:var(--radius)">
        <div class="main"><div class="title">Por cobrar</div><div class="sub">Saldo de pedidos no cancelados</div></div>
        <div class="end"><div class="amount ${f.receivable > 0 ? 'amt-out' : ''}">${$0(f.receivable)}</div></div>
      </a>

      ${cats.length ? `<div class="section-title"><h2>Por categoría</h2></div>
      <div class="card"><div class="breakdown">${cats.map((c) => `
        <div class="line"><span>${esc(c.category)} <span class="muted" style="font-size:12.5px">· ${TX_LABEL[c.type].toLowerCase()}</span></span>
        <span class="${c.type === 'ingreso' ? 'amt-in' : c.type === 'gasto' ? 'amt-out' : 'amt-inv'}">${$0(c.total)}</span></div>`).join('')}
      </div></div>` : ''}

      <div class="section-title"><h2>Movimientos</h2></div>
      <div class="chips">${[['', 'Todos'], ['ingreso', 'Ingresos'], ['gasto', 'Gastos'], ['inversion', 'Inversiones']]
        .map(([v, l]) => `<button class="chip ${v === filter ? 'active' : ''}" data-f="${v}">${l}</button>`).join('')}</div>
      <div class="card list">
        ${shown.length ? shown.map((x) => `
          <div class="list-item" data-tx="${x.id}" role="button" tabindex="0">
            <div class="tx-icon ${x.type}">${x.type === 'ingreso' ? '+' : x.type === 'gasto' ? '−' : '↗'}</div>
            <div class="main">
              <div class="title">${esc(x.description || x.category)}</div>
              <div class="sub">${shortDate(x.date)} · ${esc(x.category)}${x.method ? ' · ' + esc(x.method) : ''}</div>
            </div>
            <div class="end"><div class="amount ${x.type === 'ingreso' ? 'amt-in' : x.type === 'gasto' ? 'amt-out' : 'amt-inv'}">${x.type === 'ingreso' ? '+' : '−'}${$(x.amount)}</div></div>
          </div>`).join('')
        : `<div class="empty">${icons.doc}<strong>Sin movimientos</strong>Cargá gastos, inversiones u otros ingresos con «Movimiento». Los cobros de pedidos aparecen solos.</div>`}
      </div>`;

    view.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => {
      month = shiftMonth(month, Number(b.dataset.m));
      history.replaceState(null, '', `#/finanzas?mes=${month}`);
      render().catch(err);
    }));
    view.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.f; render().catch(err); }));
    view.querySelector('[data-add]').addEventListener('click', async () => {
      if (await txSheet(null, settings)) render().catch(err);
    });
    view.querySelectorAll('[data-tx]').forEach((el) => el.addEventListener('click', async () => {
      const x = txs.find((y) => y.id === Number(el.dataset.tx));
      if (x.orderId) { go(`/pedido/${x.orderId}`); return; }
      if (await txSheet(x, settings)) render().catch(err);
    }));
  }
  const err = (e) => toast(e.message, 'error');
  await render();
}

/** Alta / edición de un movimiento. Devuelve true si hubo cambios. */
export function txSheet(tx, settings) {
  const isNew = !tx;
  const t = tx || { type: 'gasto', date: todayISO(), category: '', description: '', amount: '', method: '' };
  let type = t.type;
  const f = h(`<form novalidate autocomplete="off">
    <div class="seg" data-type style="margin-bottom:12px">
      ${Object.entries(TX_LABEL).map(([k, l]) => `<button type="button" data-v="${k}" class="${k === type ? 'on' : ''}">${l}</button>`).join('')}
    </div>
    <div class="card form-group">
      <label class="field has-suffix"><span>Monto <b class="req">*</b></span>${numInput('amount', t.amount, 'placeholder="0"')}<span class="suffix">${esc(settings.currency)}</span></label>
      <div class="row">
        <label class="field"><span>Categoría <b class="req">*</b></span><select name="category"></select></label>
        <label class="field"><span>Fecha</span><input type="date" name="date" value="${esc(t.date)}"></label>
      </div>
      <label class="field"><span>Descripción</span><input name="description" value="${esc(t.description)}" placeholder="Ej.: 3 kg PLA negro"></label>
      <label class="field"><span>Medio de pago</span><select name="method"><option value="">—</option>${PAY_METHODS.map((m) => `<option ${m === t.method ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
    </div>
    <p class="muted" data-hint style="font-size:13.5px;margin:10px 4px 0"></p>
    ${isNew ? '' : `<button type="button" class="btn danger block mt2" data-del>${icons.trash}Eliminar movimiento</button>`}
  </form>`);
  const hints = {
    ingreso: 'Ventas sueltas u otros ingresos. Los cobros de pedidos se registran desde cada pedido.',
    gasto: 'Compras y costos del día a día: filamento, repuestos, envíos, publicidad…',
    inversion: 'Compras que duran: impresoras, herramientas, equipamiento. Se usan para calcular el recupero.',
  };
  const fillCats = () => {
    const cats = TX_CATEGORIES[type].filter((c) => c !== 'Cobro de pedido');
    const cur = cats.includes(t.category) || !t.category ? t.category : t.category;
    f.category.innerHTML = cats.map((c) => `<option ${c === cur ? 'selected' : ''}>${esc(c)}</option>`).join('')
      + (cur && !cats.includes(cur) ? `<option selected>${esc(cur)}</option>` : '');
    f.querySelector('[data-hint]').textContent = hints[type];
  };
  fillCats();
  f.querySelectorAll('[data-type] button').forEach((b) => b.addEventListener('click', () => {
    type = b.dataset.v; t.category = '';
    f.querySelectorAll('[data-type] button').forEach((x) => x.classList.toggle('on', x === b));
    fillCats();
  }));
  f.addEventListener('submit', (e) => e.preventDefault());
  const s = sheet({
    title: isNew ? 'Nuevo movimiento' : 'Editar movimiento', right: 'Guardar', content: f,
    onRight: async () => {
      const body = {
        type, amount: num(f.amount.value), category: f.category.value, date: f.date.value || todayISO(),
        description: f.description.value.trim(), method: f.elements.method.value,
      };
      if (!(body.amount > 0)) { toast('Ingresá un monto mayor a 0.', 'error'); return false; }
      try {
        await api(isNew ? '/transactions' : `/transactions/${t.id}`, { method: isNew ? 'POST' : 'PUT', body });
        toast(isNew ? `${TX_LABEL[type]} registrado` : 'Movimiento actualizado');
        return true;
      } catch (e) { toast(e.message, 'error'); return false; }
    },
  });
  f.querySelector('[data-del]')?.addEventListener('click', async () => {
    if (!(await confirmDialog(`Se eliminará este movimiento de ${money(t.amount, settings.currency)}.`, { ok: 'Eliminar', danger: true }))) return;
    try { await api(`/transactions/${t.id}`, { method: 'DELETE' }); toast('Movimiento eliminado'); s.close(true); }
    catch (e) { toast(e.message, 'error'); }
  });
  return s.done;
}
