import { randomUUID } from 'node:crypto';
import { transaction } from './db.js';

export class Problem extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function string(value, label, max, min = 0) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) {
    throw new Problem(400, `Revisa el campo «${label}».`);
  }
  return value.trim();
}

export function integer(value, label, min = 0, max = 999_999_999) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Problem(400, `Ingresa un número entero válido en «${label}».`);
  }
  return value;
}

function requireRow(row) {
  if (!row) throw new Problem(404, 'No se encontró el registro.');
  return row;
}

const publicFields = 'id, name, category, description, material, fit, image, price, previous_price, demo';
const publicSettings = 'payment, privacy, terms, shipping, warranty';

export function catalog(db) {
  const products = db.prepare(`SELECT ${publicFields} FROM products WHERE active = 1 ORDER BY id`).all();
  const sizes = db.prepare('SELECT id, size, stock > 0 AS available FROM variants WHERE product_id = ? ORDER BY id');
  return { products: products.map(product => ({ ...product, sizes: sizes.all(product.id) })),
    settings: db.prepare(`SELECT ${publicSettings} FROM settings WHERE id = 1`).get() };
}

export function dashboard(db, user) {
  const has = permission => user.permissions.includes(permission);
  const finance = has('finance');
  const result = { user };
  if (has('products') || has('inventory') || has('sales') || finance) {
    const variants = db.prepare('SELECT id, size, stock, revision FROM variants WHERE product_id = ? ORDER BY id');
    const fields = `${publicFields}, active, revision${finance ? ', cost, cost_known' : ''}`;
    const condition = has('products') || has('inventory') ? '' : 'WHERE active = 1';
    result.products = db.prepare(`SELECT ${fields} FROM products ${condition} ORDER BY active DESC, id DESC`)
      .all().map(product => ({ ...product, sizes: variants.all(product.id) }));
  }
  if (has('inventory')) {
    result.movements = db.prepare(`
      SELECT m.*, p.name, v.size, u.email FROM movements m
      JOIN variants v ON v.id = m.variant_id JOIN products p ON p.id = v.product_id
      JOIN users u ON u.id = m.user_id ORDER BY m.id DESC LIMIT 50
    `).all();
  }
  if (has('sales') || finance) {
    result.sales = db.prepare(`
      SELECT s.id, s.product_name, s.size, s.quantity, s.price, s.method, s.note, s.created_at,
        s.voided_at, u.email${finance ? ', s.cost' : ''}
      FROM sales s JOIN users u ON u.id = s.user_id ORDER BY s.id DESC LIMIT 100
    `).all();
    result.totals = db.prepare(`
      SELECT COUNT(*) AS sales, COALESCE(SUM(quantity), 0) AS units,
        COALESCE(SUM(quantity * price), 0) AS revenue
        ${finance ? ', COALESCE(SUM(quantity * (price - cost)), 0) AS profit' : ''}
      FROM sales WHERE voided_at IS NULL
    `).get();
  }
  if (finance || user.role === 'owner') {
    result.markup = db.prepare('SELECT markup FROM settings WHERE id = 1').get().markup;
  }
  if (user.role === 'owner') {
    result.settings = db.prepare(`SELECT ${publicSettings} FROM settings WHERE id = 1`).get();
    result.partners = db.prepare("SELECT id, email, permissions, active FROM users WHERE role = 'partner'")
      .all().map(user => ({ ...user, permissions: JSON.parse(user.permissions) }));
  }
  return result;
}

function imagePath(db, value) {
  const image = string(value ?? '', 'imagen', 1200);
  if (!image) return '/img/placeholder.jpg';
  if (/^\/img\/[a-z]+\.jpg$/.test(image)) return image;
  if (/^\/media\/[\da-f-]{36}$/.test(image) &&
      db.prepare('SELECT id FROM images WHERE id = ?').get(image.slice(7))) return image;
  try {
    const url = new URL(image);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch { /* Invalid URL. */ }
  throw new Problem(400, 'Usa una imagen del catálogo, un archivo o una URL HTTPS válida.');
}

export function saveProduct(db, id, data, user) {
  const name = string(data.name, 'nombre', 100, 1);
  const category = string(data.category, 'categoría', 60, 1);
  const description = string(data.description ?? '', 'descripción', 2500);
  const material = string(data.material ?? '', 'material', 200);
  const fit = string(data.fit ?? '', 'ajuste y medidas', 400);
  const image = imagePath(db, data.image);
  const price = integer(data.price, 'precio', 1);
  const previousPrice = data.previous_price === null || data.previous_price === undefined
    ? null : integer(data.previous_price, 'precio anterior', price + 1);
  const finance = user.permissions.includes('finance');
  const cost = finance ? integer(data.cost, 'costo') : 0;
  const fields = [name, category, description, material, fit, image, price, previousPrice];
  if (id === null) {
    const { lastInsertRowid } = db.prepare(`
      INSERT INTO products (name, category, description, material, fit, image, price, previous_price, cost, active, cost_known)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(...fields, cost, Number(finance), Number(finance));
    return { id: Number(lastInsertRowid) };
  }

  const revision = integer(data.revision, 'versión');
  const updated = db.prepare(`
    UPDATE products SET name = ?, category = ?, description = ?, material = ?, fit = ?,
      image = ?, price = ?, previous_price = ?, cost = CASE WHEN ? THEN ? ELSE cost END,
      cost_known = CASE WHEN ? THEN 1 ELSE cost_known END, revision = revision + 1 WHERE id = ? AND revision = ?
  `).run(...fields, Number(finance), cost, Number(finance), id, revision);
  if (!updated.changes) throw new Problem(409, 'El artículo cambió. Actualiza el panel y vuelve a intentarlo.');
  return { id };
}

export function productStatus(db, id, data, user) {
  if (typeof data.active !== 'boolean') throw new Problem(400, 'Estado inválido.');
  if (data.active && !user.permissions.includes('finance')) {
    throw new Problem(403, 'Publicar o restaurar un artículo requiere el permiso de costos y utilidades.');
  }
  if (data.active && !requireRow(db.prepare('SELECT cost_known FROM products WHERE id = ?').get(id)).cost_known) {
    throw new Problem(409, 'Registra el costo del artículo antes de publicarlo.');
  }
  const result = db.prepare('UPDATE products SET active = ?, revision = revision + 1 WHERE id = ? AND revision = ?')
    .run(Number(data.active), id, integer(data.revision, 'versión'));
  if (!result.changes) throw new Problem(409, 'El artículo cambió. Actualiza el panel y vuelve a intentarlo.');
  return { id };
}

export function addImage(db, data) {
  const encoded = data.content;
  if (typeof encoded !== 'string' || encoded.length > 4_200_000 || !/^[a-z\d+/]*={0,2}$/i.test(encoded)) {
    throw new Problem(400, 'Selecciona un archivo JPEG, PNG o WebP de hasta 3 MB.');
  }
  const bytes = Buffer.from(encoded, 'base64');
  const type = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? 'image/jpeg'
    : bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png'
    : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : '';
  if (!type || bytes.length > 3 * 1024 * 1024) throw new Problem(400, 'Selecciona un archivo JPEG, PNG o WebP de hasta 3 MB.');
  const id = randomUUID();
  db.prepare('INSERT INTO images VALUES (?, ?, ?)').run(id, type, bytes);
  return { image: `/media/${id}` };
}

function movement(db, variantId, delta, reason, user, date) {
  db.prepare('INSERT INTO movements (variant_id, delta, reason, user_id, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(variantId, delta, reason, user.id, date);
}

export function stock(db, productId, data, user) {
  const size = string(data.size, 'talla', 22, 1).toUpperCase();
  const count = integer(data.stock, 'existencias', 0, 999_999);
  const reason = string(data.reason, 'motivo', 200, 1);
  return transaction(db, () => {
    requireRow(db.prepare('SELECT id FROM products WHERE id = ?').get(productId));
    const variant = db.prepare('SELECT * FROM variants WHERE product_id = ? AND size = ?').get(productId, size);
    if ((variant?.revision ?? null) !== data.revision) {
      throw new Problem(409, 'Las existencias cambiaron. Actualiza el panel antes de ajustarlas.');
    }
    const id = variant?.id ?? Number(db.prepare('INSERT INTO variants (product_id, size, stock) VALUES (?, ?, 0)')
      .run(productId, size).lastInsertRowid);
    const delta = count - (variant?.stock ?? 0);
    if (delta) {
      db.prepare('UPDATE variants SET stock = ?, revision = revision + 1 WHERE id = ?').run(count, id);
      movement(db, id, delta, reason, user, new Date().toISOString());
    }
    return { id };
  });
}

export const methods = ['Efectivo', 'Transferencia', 'Otro'];

export function sell(db, data, user) {
  const key = string(data.requestId, 'identificador de venta', 80, 12);
  const variantId = integer(data.variantId, 'talla', 1);
  const quantity = integer(data.quantity, 'cantidad', 1, 9999);
  const price = integer(data.price, 'precio efectivo', 1);
  const method = string(data.method, 'medio de pago', 50, 1);
  if (!methods.includes(method)) throw new Problem(400, 'Selecciona un medio de pago.');
  const note = string(data.note ?? '', 'nota', 500);
  return transaction(db, () => {
    const prior = db.prepare('SELECT * FROM sales WHERE request_id = ?').get(key);
    if (prior) {
      if (prior.user_id !== user.id || prior.variant_id !== variantId || prior.quantity !== quantity ||
          prior.price !== price || prior.method !== method || prior.note !== note) {
        throw new Problem(409, 'El identificador pertenece a otra venta.');
      }
      return { id: prior.id };
    }
    const item = requireRow(db.prepare(`
      SELECT v.*, p.name, p.cost FROM variants v JOIN products p ON p.id = v.product_id
      WHERE v.id = ? AND p.active = 1
    `).get(variantId));
    if (item.stock < quantity) throw new Problem(409, 'No hay existencias suficientes para esa talla.');
    const date = new Date().toISOString();
    const { lastInsertRowid } = db.prepare(`
      INSERT INTO sales (request_id, product_name, variant_id, size, quantity, price, cost, method, note, user_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(key, item.name, variantId, item.size, quantity, price, item.cost, method, note, user.id, date);
    db.prepare('UPDATE variants SET stock = stock - ?, revision = revision + 1 WHERE id = ?').run(quantity, variantId);
    movement(db, variantId, -quantity, `Venta #${lastInsertRowid}`, user, date);
    return { id: Number(lastInsertRowid) };
  });
}

export function voidSale(db, id, user) {
  return transaction(db, () => {
    const sale = requireRow(db.prepare('SELECT * FROM sales WHERE id = ?').get(id));
    if (sale.voided_at) return { id };
    const date = new Date().toISOString();
    db.prepare('UPDATE sales SET voided_at = ? WHERE id = ?').run(date, id);
    db.prepare('UPDATE variants SET stock = stock + ?, revision = revision + 1 WHERE id = ?')
      .run(sale.quantity, sale.variant_id);
    movement(db, sale.variant_id, sale.quantity, `Anulación de venta #${id}`, user, date);
    return { id };
  });
}

export function settings(db, data) {
  const markup = integer(data.markup, 'recargo objetivo', 0, 1000);
  const content = ['payment', 'privacy', 'terms', 'shipping', 'warranty']
    .map(key => string(data[key] ?? '', key, 8000));
  db.prepare(`
    UPDATE settings SET markup = ?, payment = ?, privacy = ?, terms = ?, shipping = ?, warranty = ? WHERE id = 1
  `).run(markup, ...content);
  return { ok: true };
}
