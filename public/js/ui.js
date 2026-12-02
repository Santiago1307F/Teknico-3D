// Utilidades de interfaz: escape, toasts, hojas inferiores, confirmaciones, imágenes.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

export function h(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.childElementCount === 1 ? t.content.firstElementChild : t.content;
}

const P = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
export const icons = {
  back: P('<path d="m15 18-6-6 6-6"/>'),
  plus: P('<path d="M12 5v14M5 12h14"/>'),
  chev: P('<path d="m9 18 6-6-6-6"/>'),
  doc: P('<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>'),
  download: P('<path d="M12 4v11m0 0 4.5-4.5M12 15l-4.5-4.5M5 20h14"/>'),
  share: P('<path d="M12 15V3m0 0L7.5 7.5M12 3l4.5 4.5"/><path d="M8 11H6a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-2"/>'),
  whatsapp: P('<path d="M4 20l1.3-3.9A8 8 0 1 1 8 19z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1.2-1.3-1.8-1-.8.7a4 4 0 0 1-2.3-2.3l.7-.8-1-1.8z"/>'),
  mail: P('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'),
  edit: P('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m14 6 4 4"/>'),
  copy: P('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  trash: P('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  eye: P('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  box: P('<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>'),
  camera: P('<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>'),
  search: P('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  spool: P('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/>'),
  gear: P('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>'),
  history: P('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 3"/>'),
  chat: P('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>'),
  phone: P('<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>'),
  backup: P('<path d="M12 3v12m0 0 4-4m-4 4-4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>'),
  upload: P('<path d="M12 21V9m0 0 4 4m-4-4-4 4"/><path d="M4 7V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2"/>'),
  logout: P('<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11"/>'),
};

let toastTimer;
export function toast(msg, type = '') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = `toast ${type}`; }, type === 'error' ? 4200 : 2400);
}

/** Abre una hoja inferior. content: string HTML o elemento. Devuelve { el, body, close, done }. */
export function sheet({ title = '', content = '', left = 'Cancelar', right = '', full = false, onRight } = {}) {
  const root = document.getElementById('sheet-root');
  const backdrop = h('<div class="sheet-backdrop"></div>');
  const el = h(`<div class="sheet ${full ? 'full' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="grabber"></div>
      <div class="sheet-head">
        <button class="link left" data-act="left">${esc(left)}</button>
        <h3>${esc(title)}</h3>
        <button class="link right" data-act="right">${esc(right)}</button>
      </div>
      <div class="sheet-body"></div>
    </div>`);
  const body = el.querySelector('.sheet-body');
  if (typeof content === 'string') body.innerHTML = content; else body.append(content);
  if (!left) el.querySelector('[data-act=left]').style.visibility = 'hidden';
  if (!right) el.querySelector('[data-act=right]').style.visibility = 'hidden';
  root.append(backdrop, el);
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => { backdrop.classList.add('show'); el.classList.add('show'); });

  let resolveDone;
  const done = new Promise((r) => { resolveDone = r; });
  let closed = false;
  const close = (result) => {
    if (closed) return;
    closed = true;
    backdrop.classList.remove('show'); el.classList.remove('show');
    setTimeout(() => { backdrop.remove(); el.remove(); if (!root.children.length) document.body.style.overflow = ''; }, 300);
    resolveDone(result);
  };
  backdrop.addEventListener('click', () => close(null));
  el.querySelector('[data-act=left]').addEventListener('click', () => close(null));
  el.querySelector('[data-act=right]').addEventListener('click', async () => {
    if (onRight) { const r = await onRight(); if (r !== false) close(r); } else close(true);
  });
  return { el, body, close, done };
}

/** Menú de acciones. options: [{label, sub, icon, danger, value}] → Promise<value|null> */
export function actionMenu(title, options) {
  const s = sheet({ title, left: 'Cerrar' });
  const menu = h('<div class="menu card"></div>');
  for (const o of options) {
    const b = h(`<button class="${o.danger ? 'danger' : ''}">${o.icon ? icons[o.icon] : ''}<span>${esc(o.label)}${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</span></button>`);
    b.addEventListener('click', () => s.close(o.value));
    menu.append(b);
  }
  s.body.append(menu);
  return s.done;
}

export function confirmDialog(message, { ok = 'Confirmar', danger = false, title = '¿Estás seguro?' } = {}) {
  const s = sheet({ title, left: '' });
  s.body.append(h(`<div>
    <p style="margin:0 4px 18px;color:var(--ink-2)">${esc(message)}</p>
    <div class="gap">
      <button class="btn block ${danger ? 'danger' : 'primary'}" data-ok>${esc(ok)}</button>
      <button class="btn block ghost" data-cancel>Cancelar</button>
    </div></div>`));
  s.body.querySelector('[data-ok]').addEventListener('click', () => s.close(true));
  s.body.querySelector('[data-cancel]').addEventListener('click', () => s.close(false));
  return s.done.then((r) => !!r);
}

/** Lee una imagen y la reduce (para fotos de productos y logo). */
export function readImage(file, { max = 1000, type = 'image/jpeg', quality = 0.82 } = {}) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) return reject(new Error('El archivo no es una imagen.'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const r = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
      const ctx = c.getContext('2d');
      if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL(type, quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo leer la imagen.')); };
    img.src = url;
  });
}

/** Campo de texto numérico (teclado decimal en el celular). */
export function numInput(name, value, attrs = '') {
  const v = value === null || value === undefined || value === '' ? '' : String(value).replace('.', ',');
  return `<input name="${name}" inputmode="decimal" autocomplete="off" value="${esc(v)}" ${attrs}>`;
}

export function busy(btn, on, label) {
  if (!btn) return;
  if (on) { btn.dataset.label = btn.innerHTML; btn.disabled = true; if (label) btn.textContent = label; }
  else { btn.disabled = false; if (btn.dataset.label) btn.innerHTML = btn.dataset.label; }
}
