import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const hashToken = token => createHash('sha256').update(token).digest('hex');
const cookieAge = 8 * 60 * 60;
const unknownPassword = `${randomBytes(16).toString('hex')}:${randomBytes(64).toString('hex')}`;

export const permissions = ['products', 'inventory', 'sales', 'finance'];

export async function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await derive(password, salt, 64)).toString('hex')}`;
}

export async function validPassword(user, password) {
  const [salt, encoded] = (user?.password ?? unknownPassword).split(':');
  return timingSafeEqual(await derive(password, salt, 64), Buffer.from(encoded, 'hex')) && Boolean(user?.active);
}

export function sessionToken(req) {
  return req.headers.cookie?.match(/(?:^|;\s*)lulo_session=([a-f0-9]{64})(?:;|$)/)?.[1];
}

export function sessionUser(db, req) {
  const token = sessionToken(req);
  if (!token) return null;
  const user = db.prepare(`
    SELECT u.id, u.email, u.role, u.permissions FROM sessions s
    JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires > ? AND u.active = 1
  `).get(hashToken(token), Date.now());
  if (user) user.permissions = user.role === 'owner' ? permissions : JSON.parse(user.permissions);
  return user;
}

export function clearSession(db, req) {
  const token = sessionToken(req);
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(hashToken(token));
}

export function newSession(db, user) {
  const token = randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now());
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hashToken(token), user.id, Date.now() + cookieAge * 1000);
  return token;
}

export function sessionCookie(token, secure) {
  return `lulo_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? cookieAge : 0}${secure ? '; Secure' : ''}`;
}
