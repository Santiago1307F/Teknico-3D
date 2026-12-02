import { api } from '../api.js';
import { icons, esc } from '../ui.js';
import { getSettings } from '../store.js';
import { money } from '../format.js';
import { quoteRow, emptyState } from './common.js';

export async function renderQuotes(view) {
  const settings = await getSettings();
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  let status = qs.get('estado') || '';
  let q = '';

  view.innerHTML = `
    <div class="topbar"></div>
    <h1 class="page-title">Presupuestos</h1>
    <div class="search">${icons.search}<input type="search" placeholder="Buscar cliente, producto o número" aria-label="Buscar"></div>
    <div class="chips">
      ${[['', 'Todos'], ['pendiente', 'Pendientes'], ['aceptado', 'Aceptados'], ['rechazado', 'Rechazados']]
        .map(([v, l]) => `<button class="chip ${v === status ? 'active' : ''}" data-status="${v}">${l}</button>`).join('')}
    </div>
    <div class="results"></div>`;

  const results = view.querySelector('.results');
  let seq = 0;
  async function load() {
    const my = ++seq;
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (q) params.set('q', q);
    const list = await api('/quotes?' + params);
    if (my !== seq) return;
    const total = list.reduce((a, x) => a + x.total, 0);
    results.innerHTML = list.length
      ? `<div class="muted" style="font-size:13.5px;margin:0 4px 8px">${list.length} presupuesto${list.length === 1 ? '' : 's'} · ${esc(money(total, settings.currency, { decimals: 0 }))}</div>
         <div class="card list">${list.map((x) => quoteRow(x, settings.currency)).join('')}</div>`
      : `<div class="card">${emptyState(q || status ? 'Sin resultados' : 'Todavía no hay presupuestos',
          q || status ? 'Probá con otra búsqueda o filtro.' : 'Los presupuestos que guardes aparecerán acá.',
          q || status ? '' : '<a class="btn primary" href="#/nuevo">Nuevo presupuesto</a>')}</div>`;
  }

  view.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => {
    status = c.dataset.status;
    view.querySelectorAll('.chip').forEach((x) => x.classList.toggle('active', x === c));
    history.replaceState(null, '', '#/presupuestos' + (status ? '?estado=' + status : ''));
    load().catch(showErr);
  }));
  let t;
  view.querySelector('input[type=search]').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => { q = e.target.value.trim(); load().catch(showErr); }, 220);
  });
  const showErr = (e) => { results.innerHTML = `<div class="card">${emptyState('Error', e.message)}</div>`; };
  await load();
}
