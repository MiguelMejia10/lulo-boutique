import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { apiHandler } from '../server/api.js';
import { passwordHash } from '../server/auth.js';
import { openDatabase } from '../server/db.js';

test('los permisos y la caja protegen los costos y mantienen el inventario consistente', async t => {
  const db = openDatabase(':memory:');
  const password = ' Clave de prueba de acceso ';
  db.prepare("INSERT INTO users (email, password, role, permissions) VALUES (?, ?, 'owner', '[]')")
    .run('owner@example.com', await passwordHash(password));
  const origin = new URL('http://localhost');
  const api = apiHandler(db, origin);
  const server = createServer(async (req, res) => {
    try {
      res.end(JSON.stringify(await api(req, res, req.url)));
    } catch (error) {
      res.statusCode = error.status || 500;
      res.end(JSON.stringify({ error: error.message }));
    }
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });

  const url = `http://127.0.0.1:${server.address().port}/api`;
  let cookie;
  async function call(path, method = 'GET', payload, expected = 200, options = {}) {
    const response = await fetch(url + path, {
      method,
      headers: { Origin: options.origin ?? origin.origin, 'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {}) },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const data = await response.json();
    assert.equal(response.status, expected, `${method} ${path} returned ${JSON.stringify(data)}`);
    return { data, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  }

  await call('/panel', 'GET', undefined, 401);
  await call('/login', 'POST', { email: 'owner@example.com', password }, 403, { origin: 'http://localhost:9000' });
  const owner = await call('/login', 'POST', { email: 'owner@example.com', password });
  cookie = owner.cookie;

  const partnerEmail = 'partner@example.com';
  const { data: partner } = await call('/partners', 'POST', {
    email: partnerEmail, password, permissions: ['products'], active: true,
  });
  cookie = undefined;
  const partnerSession = await call('/login', 'POST', { email: partnerEmail, password });
  cookie = partnerSession.cookie;
  const fields = { name: 'Top de prueba', category: 'Tops', price: 90000, cost: 10000 };
  const { data: created } = await call('/products', 'POST', fields);
  const { data: partnerPanel } = await call('/panel');
  assert.equal(partnerPanel.products[0].active, 0);
  assert.equal(partnerPanel.products[0].cost, undefined);
  assert.equal(partnerPanel.sales, undefined);
  await call(`/products/${created.id}/status`, 'PUT', { active: true, revision: 0 }, 403);
  await call(`/products/${created.id}/stock`, 'PUT', {}, 403);
  await call('/sales', 'POST', {}, 403);

  cookie = owner.cookie;
  await call(`/products/${created.id}/status`, 'PUT', { active: true, revision: 0 }, 409);
  await call(`/products/${created.id}`, 'PUT', { ...fields, cost: 60000, revision: 0 });
  await call(`/products/${created.id}/status`, 'PUT', { active: true, revision: 1 });
  const stockPath = `/products/${created.id}/stock`;
  const adjustment = { size: 'M', stock: 4, reason: 'Compra inicial', revision: null };
  const { data: variant } = await call(stockPath, 'PUT', adjustment);
  await call(stockPath, 'PUT', adjustment, 409);
  const { data: publicCatalog } = await call('/catalog');
  assert.equal(publicCatalog.products[0].cost, undefined);
  assert.deepEqual(publicCatalog.products[0].sizes[0], { id: variant.id, size: 'M', available: 1 });

  const sale = { requestId: randomUUID(), variantId: variant.id, quantity: 2, price: 90000, method: 'Efectivo' };
  const { data: saved } = await call('/sales', 'POST', sale);
  const { data: retry } = await call('/sales', 'POST', sale);
  assert.equal(retry.id, saved.id);
  await call('/sales', 'POST', { ...sale, requestId: randomUUID(), quantity: 3 }, 409);
  await call(stockPath, 'PUT', { ...adjustment, revision: 1 }, 409);
  const { data: panel } = await call('/panel');
  assert.equal(panel.products[0].sizes[0].stock, 2);
  assert.deepEqual(panel.totals, { sales: 1, units: 2, revenue: 180000, profit: 60000 });

  await call(`/products/${created.id}/status`, 'PUT', { active: false, revision: 2 });
  assert.equal((await call('/catalog')).data.products.length, 0);
  await call(`/sales/${saved.id}/void`, 'POST', {});
  await call(`/sales/${saved.id}/void`, 'POST', {});
  assert.equal((await call('/panel')).data.products[0].sizes[0].stock, 4);
  assert.equal((await call('/panel')).data.totals.profit, 0);

  await call(`/partners/${partner.id}`, 'PUT', { email: partnerEmail, permissions: ['inventory'], active: true });
  cookie = partnerSession.cookie;
  await call('/products', 'POST', fields, 403);
  assert.deepEqual((await call('/panel')).data.user.permissions, ['inventory']);
  cookie = owner.cookie;
  await call(`/partners/${partner.id}`, 'PUT', { email: partnerEmail, permissions: [], active: false });
  cookie = partnerSession.cookie;
  await call('/panel', 'GET', undefined, 401);
});
