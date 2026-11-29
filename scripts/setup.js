import { openDatabase, transaction } from '../server/db.js';
import { passwordHash } from '../server/auth.js';

const db = openDatabase();
const email = (process.env.OWNER_EMAIL ?? '').trim().toLowerCase();
const password = process.env.OWNER_PASSWORD ?? '';
const demo = process.env.DEMO_CATALOG === '1';
const existing = db.prepare("SELECT id FROM users WHERE role = 'owner'").get();
if (!existing) {
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 200) {
    throw new Error('Define OWNER_EMAIL y una contraseña de 12 a 200 caracteres en .env.');
  }
  db.prepare("INSERT INTO users (email, password, role, permissions) VALUES (?, ?, 'owner', '[]')")
    .run(email, await passwordHash(password));
  console.log('Cuenta de propietaria creada.');
} else {
  console.log('La cuenta propietaria ya existe.');
}

if (demo) {
  const seed = [
    ['Vestido Brisa', 'Vestidos', 'Vestido midi de escote recto y silueta ligera.', 'Tejido suave', 'Midi, ajuste recto', 'vestido', 139900, 169900, 83000],
    ['Set Aura', 'Conjuntos', 'Chaleco abotonado y pantalón amplio en tono marfil.', 'Mezcla de lino', 'Tiro alto, pierna amplia', 'set', 189900, null, 115000],
    ['Top Noche', 'Tops', 'Top negro de escote cuadrado para combinar con tus básicos.', 'Punto elástico', 'Ajustado', 'top', 69900, null, 36000],
    ['Jean Marea', 'Pantalones', 'Jean azul de tiro alto con pierna ancha.', 'Denim', 'Tiro alto, pierna amplia', 'jean', 149900, 179900, 91000],
  ];
  transaction(db, () => {
    if (db.prepare('SELECT 1 FROM products LIMIT 1').get()) return;
    const add = db.prepare(`
      INSERT INTO products (name, category, description, material, fit, image, price, previous_price, cost, demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    const variant = db.prepare('INSERT INTO variants (product_id, size, stock) VALUES (?, ?, ?)');
    for (const [name, category, description, material, fit, image, price, previousPrice, cost] of seed) {
      const { lastInsertRowid } = add.run(name, category, description, material, fit, `/img/${image}.jpg`, price, previousPrice, cost);
      for (const [size, stock] of [['S', 3], ['M', 5], ['L', 2]]) variant.run(lastInsertRowid, size, stock);
    }
    console.log('Catálogo de muestra creado.');
  });
}
db.close();
