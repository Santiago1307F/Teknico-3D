// Cliente de la API con caché local para consultar sin conexión.
const TOKEN_KEY = 'p3d.token';
const CACHE_PREFIX = 'p3d.cache:';

export class ApiError extends Error {
  constructor(message, status = 0) { super(message); this.status = status; }
}

export const auth = {
  get token() { return localStorage.getItem(TOKEN_KEY) || ''; },
  set token(v) { v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY); },
};

export let lastWasOffline = false;

export async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (auth.token) headers.Authorization = `Bearer ${auth.token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch('/api' + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    if (method === 'GET') {
      const cached = localStorage.getItem(CACHE_PREFIX + path);
      if (cached) { lastWasOffline = true; window.dispatchEvent(new Event('p3d:offline')); return JSON.parse(cached); }
    }
    throw new ApiError('Sin conexión con el servidor. Revisá tu internet e intentá de nuevo.');
  }
  let data = {};
  try { data = await res.json(); } catch { /* sin cuerpo */ }
  if (res.status === 401 && !path.startsWith('/auth')) {
    auth.token = '';
    window.dispatchEvent(new Event('p3d:unauthorized'));
  }
  if (!res.ok) throw new ApiError(data.error || `Error ${res.status}`, res.status);
  if (method === 'GET') {
    lastWasOffline = false;
    try { localStorage.setItem(CACHE_PREFIX + path, JSON.stringify(data)); } catch { /* sin espacio: no se cachea */ }
  } else {
    // Cualquier cambio invalida listados cacheados.
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith(CACHE_PREFIX + '/quotes?') || k === CACHE_PREFIX + '/stats') localStorage.removeItem(k);
    }
  }
  return data;
}
