const formats = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
export const money = value => formats.format(value);
export const instagram = 'https://www.instagram.com/luloboutique_ctg/';
export const placeholderImage = '/img/placeholder.jpg';

const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const html = (value = '') => String(value ?? '').replace(/[&<>"']/g, char => escapes[char]);
export const $ = (selector, root = document) => root.querySelector(selector);

export async function api(path, method = 'GET', data) {
  const response = await fetch(`/api${path}`, {
    method, headers: { Accept: 'application/json', ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: data === undefined ? undefined : JSON.stringify(data),
    cache: 'no-store',
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error || 'La solicitud falló.'), { status: response.status });
  return result;
}

document.addEventListener('error', event => {
  if (event.target instanceof HTMLImageElement && !event.target.src.endsWith(placeholderImage)) {
    event.target.src = placeholderImage;
  }
}, true);
