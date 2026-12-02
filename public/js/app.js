// Arranque de la app y enrutador por hash.
import { api, auth } from './api.js';
import { toast } from './ui.js';
import { renderLogin } from './views/login.js';
import { renderHome } from './views/home.js';
import { renderQuotes } from './views/quotes.js';
import { renderDetail } from './views/detail.js';
import { renderEditor } from './views/editor.js';
import { renderMaterials } from './views/materials.js';
import { renderSettings } from './views/settings.js';
import { renderOrders } from './views/orders.js';
import { renderOrderDetail } from './views/order-detail.js';
import { renderFinance } from './views/finance.js';

const routes = [
  [/^\/$/, renderHome, 'home'],
  [/^\/presupuestos$/, renderQuotes, 'quotes'],
  [/^\/presupuesto\/(\d+)$/, renderDetail, 'quotes'],
  [/^\/nuevo$/, renderEditor, null],
  [/^\/editar\/(\d+)$/, renderEditor, null],
  [/^\/pedidos$/, renderOrders, 'orders'],
  [/^\/pedido\/(\d+)$/, renderOrderDetail, 'orders'],
  [/^\/finanzas$/, renderFinance, 'finance'],
  [/^\/materiales$/, renderMaterials, 'home'],
  [/^\/ajustes$/, renderSettings, 'home'],
];

const view = document.getElementById('view');
let cleanup = null;
let authChecked = false;

export function go(path) {
  if (location.hash === '#' + path) route(); else location.hash = path;
}

async function ensureAuth() {
  if (authChecked) return true;
  try {
    const s = await api('/auth/status');
    if (!s.required || s.ok) { authChecked = true; return true; }
    return false;
  } catch {
    // Sin conexión: se muestran los datos guardados en el dispositivo.
    return true;
  }
}

async function route() {
  const path = (location.hash.slice(1) || '/').split('?')[0];
  if (typeof cleanup === 'function') { try { cleanup(); } catch { /* */ } }
  cleanup = null;
  document.getElementById('sheet-root').innerHTML = '';
  document.body.style.overflow = '';

  if (!(await ensureAuth())) {
    document.body.classList.add('no-tabbar');
    renderLogin(view, () => { authChecked = true; route(); });
    return;
  }

  const match = routes.find(([re]) => re.test(path));
  if (!match) { go('/'); return; }
  const [re, fn, tab] = match;
  const params = path.match(re).slice(1);
  document.body.classList.toggle('no-tabbar', tab === null);
  document.querySelectorAll('.tabbar a[data-tab]').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  view.className = 'view';
  view.innerHTML = '<div class="spinner"></div>';
  window.scrollTo(0, 0);
  try {
    cleanup = await fn(view, ...params);
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="empty"><strong>No se pudo cargar</strong>${e.message || ''}<div class="mt2"><button class="btn" onclick="location.reload()">Reintentar</button></div></div>`;
  }
}

window.addEventListener('hashchange', route);
window.addEventListener('p3d:unauthorized', () => { authChecked = false; route(); });
let offlineShown = false;
window.addEventListener('p3d:offline', () => {
  if (!offlineShown) { offlineShown = true; toast('Sin conexión: mostrando datos guardados'); setTimeout(() => { offlineShown = false; }, 30000); }
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

route();
