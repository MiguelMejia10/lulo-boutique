import { newSession, validPassword, passwordHash, clearSession, permissions, sessionCookie, sessionUser } from './auth.js';
import { transaction } from './db.js';
import {
  Problem, string, catalog, dashboard, saveProduct, productStatus,
  addImage, stock, sell, voidSale, settings,
} from './store.js';

async function body(req, max = 48_000) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new Problem(415, 'La solicitud debe usar JSON.');
  }
  if (Number(req.headers['content-length']) > max) throw new Problem(413, 'El contenido es demasiado grande.');
  let length = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > max) throw new Problem(413, 'El contenido es demasiado grande.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks));
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error();
    return value;
  } catch {
    throw new Problem(400, 'El formato de la solicitud es inválido.');
  }
}

function emailAddress(value) {
  const email = string(value, 'correo', 254, 3).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Problem(400, 'Ingresa un correo válido.');
  return email;
}

function passwordValue(value, min) {
  if (typeof value !== 'string' || value.length < min || value.length > 200) {
    throw new Problem(400, 'Revisa la longitud de la contraseña.');
  }
  return value;
}

async function savePartner(db, id, data) {
  const email = emailAddress(data.email);
  if (!Array.isArray(data.permissions) || data.permissions.some(value => !permissions.includes(value))) {
    throw new Problem(400, 'Selecciona permisos válidos.');
  }
  const access = JSON.stringify([...new Set(data.permissions)]);
  if (typeof data.active !== 'boolean') throw new Problem(400, 'Estado inválido.');
  const password = data.password ? await passwordHash(passwordValue(data.password, 12)) : null;
  if (!password && !id) throw new Problem(400, 'La contraseña debe tener al menos 12 caracteres.');
  return transaction(db, () => {
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing && existing.id !== id) throw new Problem(409, 'Ese correo ya está en uso.');
    if (!id) {
      const { lastInsertRowid } = db.prepare("INSERT INTO users (email, password, role, permissions, active) VALUES (?, ?, 'partner', ?, ?)")
        .run(email, password, access, Number(data.active));
      return { id: Number(lastInsertRowid) };
    }
    const changed = db.prepare(`
      UPDATE users SET email = ?, password = COALESCE(?, password), permissions = ?, active = ?
      WHERE id = ? AND role = 'partner'
    `).run(email, password, access, Number(data.active), id);
    if (!changed.changes) throw new Problem(404, 'No se encontró ese socio.');
    if (!data.active || password) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    return { id };
  });
}

export function apiHandler(db, origin) {
  const loginAttempts = new Map();
  const secure = origin.protocol === 'https:';

  function throttle(req, email) {
    const now = Date.now();
    for (const [key, value] of loginAttempts) {
      if (value.until <= now) loginAttempts.delete(key);
    }
    if (loginAttempts.size >= 5000) throw new Problem(429, 'Intenta de nuevo en unos minutos.');
    const keys = [`ip:${req.socket.remoteAddress}`, `email:${email}`];
    const attempts = keys.map(key => loginAttempts.get(key) ?? { count: 0, until: now + 600_000 });
    if (attempts[0].count >= 60 || attempts[1].count >= 12) throw new Problem(429, 'Intenta de nuevo en unos minutos.');
    keys.forEach((key, index) => {
      attempts[index].count++;
      loginAttempts.set(key, attempts[index]);
    });
    return () => loginAttempts.delete(keys[1]);
  }

  const routes = [
    ['GET', /^\/api\/panel$/, 'session', (id, data, user) => dashboard(db, user)],
    ['POST', /^\/api\/products$/, 'products', (id, data, user) => saveProduct(db, null, data, user)],
    ['PUT', /^\/api\/products\/(\d+)$/, 'products', (id, data, user) => saveProduct(db, id, data, user)],
    ['PUT', /^\/api\/products\/(\d+)\/status$/, 'products', (id, data, user) => productStatus(db, id, data, user)],
    ['POST', /^\/api\/images$/, 'products', (id, data) => addImage(db, data), 4_300_000],
    ['PUT', /^\/api\/products\/(\d+)\/stock$/, 'inventory', (id, data, user) => stock(db, id, data, user)],
    ['POST', /^\/api\/sales$/, 'sales', (id, data, user) => sell(db, data, user)],
    ['POST', /^\/api\/sales\/(\d+)\/void$/, 'owner', (id, data, user) => voidSale(db, id, user)],
    ['PUT', /^\/api\/settings$/, 'owner', (id, data) => settings(db, data), 180_000],
    ['POST', /^\/api\/partners$/, 'owner', (id, data) => savePartner(db, null, data)],
    ['PUT', /^\/api\/partners\/(\d+)$/, 'owner', (id, data) => savePartner(db, id, data)],
  ];

  return async (req, res, pathname) => {
    const verb = req.method;
    if (verb !== 'GET' && req.headers.origin !== origin.origin) {
      throw new Problem(403, 'La solicitud no proviene de la tienda.');
    }
    if (verb === 'GET' && pathname === '/api/catalog') return catalog(db);
    if (verb === 'POST' && pathname === '/api/login') {
      const data = await body(req);
      const email = emailAddress(data.email);
      const password = passwordValue(data.password, 1);
      const clearFailedAttempts = throttle(req, email);
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
      if (!await validPassword(user, password)) throw new Problem(401, 'Correo o contraseña incorrectos.');
      const current = db.prepare('SELECT active, password FROM users WHERE id = ?').get(user.id);
      if (!current?.active || current.password !== user.password) throw new Problem(401, 'Correo o contraseña incorrectos.');
      clearFailedAttempts();
      clearSession(db, req);
      res.setHeader('Set-Cookie', sessionCookie(newSession(db, user), secure));
      return { ok: true };
    }
    if (verb === 'POST' && pathname === '/api/logout') {
      clearSession(db, req);
      res.setHeader('Set-Cookie', sessionCookie('', secure));
      return { ok: true };
    }
    for (const [method, route, permission, action, max] of routes) {
      const match = verb === method && pathname.match(route);
      if (!match) continue;
      const user = sessionUser(db, req);
      if (!user) throw new Problem(401, 'Inicia sesión para continuar.');
      if (permission !== 'session' && (permission === 'owner' ? user.role !== 'owner' : !user.permissions.includes(permission))) {
        throw new Problem(403, 'Tu cuenta no tiene permiso para esta acción.');
      }
      const data = verb === 'GET' ? {} : await body(req, max);
      if (verb !== 'GET' && JSON.stringify(sessionUser(db, req)) !== JSON.stringify(user)) {
        throw new Problem(403, 'Tu sesión o tus permisos cambiaron. Actualiza el panel.');
      }
      return action(Number(match[1]), data, user);
    }
    throw new Problem(404, 'No se encontró la ruta.');
  };
}
