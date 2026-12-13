export const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, ''); // empty = same origin (local proxy or single-service deploy)
export async function api(path, opts = {}) {
  const token = localStorage.getItem('token');
  const res = await fetch(BASE + '/api' + path, { method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(data.error || 'Request failed'); err.data = data; throw err; }
  return data;
}
