import { api, auth } from '../api.js';
import { h, busy } from '../ui.js';

export function renderLogin(view, onOk) {
  view.className = 'view';
  view.innerHTML = '';
  const el = h(`<form class="login" autocomplete="on">
    <img src="/icons/icon-192.png" alt="">
    <h1>Presupuestos 3D</h1>
    <p>Ingresá tu contraseña para continuar.</p>
    <div class="card form-group">
      <label class="field"><span>Contraseña</span>
        <input type="password" name="password" autocomplete="current-password" required autofocus></label>
    </div>
    <p class="err" style="color:var(--bad);min-height:22px;margin:10px 0 6px;font-size:14px"></p>
    <button class="btn primary block" type="submit">Ingresar</button>
  </form>`);
  view.append(el);
  el.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = el.querySelector('button');
    busy(btn, true, 'Ingresando…');
    try {
      const r = await api('/auth/login', { method: 'POST', body: { password: el.password.value } });
      auth.token = r.token;
      onOk();
    } catch (err) {
      el.querySelector('.err').textContent = err.message;
      busy(btn, false);
    }
  });
}
