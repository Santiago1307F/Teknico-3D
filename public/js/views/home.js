import { api } from '../api.js';
import { esc, icons } from '../ui.js';
import { money, number } from '../format.js';
import { getSettings } from '../store.js';
import { quoteRow, orderRow, emptyState } from './common.js';

export async function renderHome(view) {
  const [stats, settings] = await Promise.all([api('/stats'), getSettings()]);
  const cur = settings.currency;
  const $0 = (n) => money(n, cur, { decimals: 0 });
  const month = new Date().toLocaleDateString('es-AR', { month: 'long' });
  const hour = new Date().getHours();
  const greet = hour < 13 ? 'Buen día' : hour < 20 ? 'Buenas tardes' : 'Buenas noches';

  view.innerHTML = `
    <div class="topbar" style="gap:10px">
      ${settings.business.logo ? `<img src="${settings.business.logo}" alt="" style="height:34px;width:auto;object-fit:contain">` : ''}
      <div class="muted" style="font-weight:550">${esc(settings.business.name)}</div>
      <div class="spacer"></div>
      <a class="icon-btn" href="#/ajustes" aria-label="Ajustes">${icons.gear}</a>
    </div>
    <h1 class="page-title">${greet}</h1>

    <a class="hero-new" href="#/nuevo">
      <div class="plus">${icons.plus}</div>
      <div><strong>Nuevo presupuesto</strong><span>Calculá costos y generá el PDF</span></div>
      <svg class="chev" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 18 6-6-6-6"/></svg>
    </a>

    <div class="stats">
      <div class="card stat wide">
        <div class="label">Presupuestado en ${esc(month)}</div>
        <div class="value num">${$0(stats.monthTotal)}</div>
        <div class="foot">${number(stats.monthCount)} presupuesto${stats.monthCount === 1 ? '' : 's'} · ${$0(stats.monthAccepted)} aceptado</div>
      </div>
      <a class="card stat" href="#/presupuestos?estado=pendiente">
        <div class="label"><span class="dot pendiente"></span>Pendientes</div>
        <div class="value num">${number(stats.pending)}</div>
      </a>
      <a class="card stat" href="#/presupuestos?estado=aceptado">
        <div class="label"><span class="dot aceptado"></span>Aceptados</div>
        <div class="value num">${number(stats.accepted)}</div>
      </a>
    </div>

    <div class="section-title"><h2>Negocio en ${esc(month)}</h2><a href="#/finanzas">Finanzas</a></div>
    <div class="stats">
      <a class="card stat" href="#/pedidos?estado=activos">
        <div class="label">Pedidos en curso</div>
        <div class="value num">${number(stats.activeOrders)}</div>
      </a>
      <a class="card stat" href="#/pedidos?estado=activos">
        <div class="label">Por cobrar</div>
        <div class="value sm num ${stats.receivable > 0 ? 'neg' : ''}">${$0(stats.receivable)}</div>
      </a>
      <a class="card stat wide" href="#/finanzas">
        <div class="label">Resultado del mes</div>
        <div class="value num ${stats.monthResult >= 0 ? 'pos' : 'neg'}">${$0(stats.monthResult)}</div>
        <div class="foot">Cobrado ${$0(stats.monthIncome)} · gastos ${$0(stats.monthExpenses)}</div>
      </a>
    </div>

    ${stats.upcomingOrders.length ? `
    <div class="section-title"><h2>Próximas entregas</h2><a href="#/pedidos">Ver pedidos</a></div>
    <div class="card list">${stats.upcomingOrders.map((o) => orderRow(o, cur)).join('')}</div>` : ''}

    <div class="section-title"><h2>Presupuestos recientes</h2><a href="#/presupuestos">Ver todos</a></div>
    <div class="card list">
      ${stats.recent.length ? stats.recent.map((q) => quoteRow(q, cur)).join('')
        : emptyState('Todavía no hay presupuestos', 'Creá el primero con el botón de arriba.')}
    </div>

    <div class="section-title"><h2>Accesos</h2></div>
    <div class="quick">
      <a class="card" href="#/materiales">${icons.spool}Materiales</a>
      <a class="card" href="#/finanzas">${icons.backup}Cargar gasto</a>
      <a class="card" href="#/ajustes">${icons.gear}Configuración</a>
    </div>`;
}
