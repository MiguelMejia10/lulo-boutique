import { $, api, html, money, placeholderImage } from './shared.js';

const panel = $('#dashboard');
const login = $('#login');
const nav = $('#sections');
const workspace = $('#workspace');
const editor = $('#editor');
const content = $('#editor-content');
const notice = $('#notice');
const dates = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' });
const percent = new Intl.NumberFormat('es-CO', { style: 'percent', maximumFractionDigits: 1 });
const accessLabels = {
  products: 'Editar artículos y archivar',
  inventory: 'Ajustar stock y ver movimientos',
  sales: 'Registrar ventas y ver ingresos',
  finance: 'Consultar costos y utilidades',
};
const methods = ['Efectivo', 'Transferencia', 'Otro'];
let data;
let current = '';
let saleRequestId;
const has = permission => data.user.permissions.includes(permission);
const owner = () => data.user.role === 'owner';
const productById = id => data.products.find(product => product.id === id);
const input = (name, value = '', attrs = '', type = 'text') =>
  `<input name="${name}" type="${type}" value="${html(value)}" ${attrs}>`;
const numeric = (name, value = '', min = 0, max = 999999999, required = true) =>
  input(name, value, `min="${min}" max="${max}" step="1" ${required ? 'required' : ''}`, 'number');
const textarea = (name, value = '', max = 8000, rows = 4) =>
  `<textarea name="${name}" maxlength="${max}" rows="${rows}">${html(value)}</textarea>`;
const field = (label, control, modifier = '') => `<label class="${modifier}">${label}${control}</label>`;
const button = (label, action, id = '', style = 'outline') =>
  `<button class="button ${style}" type="button" data-action="${action}" data-id="${id}">${label}</button>`;
const submit = label => `<button class="button dark" type="submit">${label}</button><p class="error" role="alert"></p>`;
const status = (label, style) => `<span class="status ${style}">${label}</span>`;
const rowList = (headers, rows, empty) => rows.length
  ? `<div class="table-scroll" tabindex="0" role="region" aria-label="${html(headers[0])}"><table><thead><tr>
    ${headers.map(header => `<th scope="col">${header}</th>`).join('')}</tr></thead><tbody>
    ${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
  : `<p class="muted">${empty}</p>`;

function sections() {
  return [
    ['products', 'Artículos', has('products'), renderProducts],
    ['inventory', 'Inventario', has('inventory'), renderInventory],
    ['sales', 'Caja', has('sales') || has('finance'), renderSales],
    ['partners', 'Cuentas y permisos', owner(), renderPartners],
    ['settings', 'Configuración', owner(), renderSettings],
  ].filter(([, , enabled]) => enabled);
}

function selectSection(hash) {
  const available = sections();
  const section = available.find(([key]) => key === hash) ?? available[0];
  current = section?.[0] || '';
  nav.innerHTML = available.map(([key, label]) =>
    `<a href="#${key}" ${key === current ? 'aria-current="page"' : ''}>${label}</a>`).join('');
  workspace.innerHTML = section ? section[3]() : '<p class="panel">Tu cuenta aún no tiene secciones habilitadas.</p>';
  if (current === 'sales' && has('finance')) updateCalculator();
}

function renderProducts() {
  return `<section class="panel">
    <div class="section-heading"><div><h2>Artículos</h2><p class="muted">Edita el catálogo y publica o archiva prendas.</p></div>
      ${button('Nuevo artículo', 'product', '', 'dark')}</div>
    ${rowList(['Artículo', 'Estado', 'Precio', 'Acciones'], data.products.map(product => [
      `<div class="article-cell"><img src="${html(product.image)}" alt="" width="48" height="58"><div><strong>${html(product.name)}</strong><small>${html(product.category)}${product.demo ? ' · Muestra' : ''}</small></div></div>`,
      product.active ? status('Publicado', 'good') : status('Archivado o borrador', 'neutral'),
      money(product.price),
      `<div class="actions">${button('Editar', 'product', product.id)}
        ${product.active ? button('Archivar', 'archive', product.id) : has('finance') ? button('Publicar', 'publish', product.id) : ''}</div>`,
    ]), 'Aún no hay artículos. Agrega el primero para empezar.')}
  </section>`;
}

function renderInventory() {
  const rows = data.products.flatMap(product => product.sizes.map(size => [
    html(product.name) + (product.active ? '' : '<small>Archivado o borrador</small>'),
    html(size.size),
    size.stock <= 2 ? status(size.stock ? `${size.stock} · Stock bajo` : '0 · Agotado', 'warn') : String(size.stock),
    button('Ajustar', 'stock', size.id),
  ]));
  const movements = data.movements.map(item => [
    html(dates.format(new Date(item.created_at))), html(item.name), html(item.size), item.delta > 0 ? `+${item.delta}` : item.delta,
    html(item.reason), html(item.email),
  ]);
  return `<section class="panel">
    <div class="section-heading"><div><h2>Inventario</h2><p class="muted">Controla las unidades por artículo y talla.</p></div>
      ${data.products.length ? button('Añadir talla', 'variant', '', 'dark') : ''}</div>
    ${rowList(['Artículo', 'Talla', 'Existencias', 'Acciones'], rows, 'Aún no hay tallas registradas.')}
  </section>
  <section class="panel"><div class="section-heading"><div><h2>Movimientos recientes</h2><p class="muted">Últimos 50 ajustes, ventas y anulaciones.</p></div></div>
    ${rowList(['Fecha', 'Artículo', 'Talla', 'Unidades', 'Motivo', 'Usuario'], movements, 'Aún no hay movimientos registrados.')}
  </section>`;
}

function renderSales() {
  const finance = has('finance');
  const totals = [['Ingresos', money(data.totals.revenue)], ['Unidades vendidas', data.totals.units], ['Ventas activas', data.totals.sales]];
  if (finance) totals.push(['Utilidad bruta', money(data.totals.profit)]);
  const columns = ['Venta', 'Artículo', 'Unidades', 'Medio', 'Total'];
  if (finance) columns.push('Utilidad bruta', 'Ganancia sobre costo');
  columns.push('Estado');
  if (owner()) columns.push('Acciones');
  const rows = data.sales.map(sale => {
    const revenue = sale.price * sale.quantity;
    const cost = finance ? sale.cost * sale.quantity : 0;
    const profit = revenue - cost;
    const fields = [
      `<strong>#${sale.id}</strong><small>${html(dates.format(new Date(sale.created_at)))}</small><small>${html(sale.email)}</small>`,
      `${html(sale.product_name)} · ${html(sale.size)}${sale.note ? `<small>${html(sale.note)}</small>` : ''}`,
      sale.quantity, html(sale.method), money(revenue),
    ];
    if (finance) fields.push(money(profit), cost ? percent.format(profit / cost) : '—');
    fields.push(sale.voided_at ? status('Anulada', 'neutral') : status('Vendida', 'good'));
    if (owner()) fields.push(sale.voided_at ? '—' : button('Anular', 'void', sale.id));
    return fields;
  });
  const canSell = has('sales') && data.products.some(product => product.active && product.sizes.some(size => size.stock));
  return `<section class="panel">
    <div class="section-heading"><div><h2>Caja</h2><p class="muted">Ventas registradas fuera de la web.</p></div>
      ${canSell ? button('Registrar venta', 'sale', '', 'dark') : ''}</div>
    ${has('sales') && !canSell ? '<p class="muted availability-note">Agrega existencias a un artículo publicado para registrar una venta.</p>' : ''}
    <div class="kpis">${totals.map(([label, value]) => `<div><span>${label}</span><strong>${value}</strong></div>`).join('')}</div>
    ${rowList(columns, rows, 'Aún no hay ventas registradas.')}
    ${rows.length ? '<p class="muted recent">Se muestran hasta 100 ventas recientes. Los totales incluyen todo el historial activo.</p>' : ''}
  </section>
  ${finance ? `<section class="panel">
    <div class="section-heading"><div><h2>Calculadora de precios</h2><p class="muted">El recargo se aplica al costo unitario.</p></div></div>
    <div id="calculator" class="form-grid">
      ${field('Artículo (opcional)', `<select name="product"><option value="">Ingresa un costo manual</option>${data.products.map(item =>
        `<option value="${item.id}">${html(item.name)}</option>`).join('')}</select>`)}
      ${field('Costo unitario (COP)', numeric('cost', 0))}
      ${field('Recargo objetivo (%)', numeric('markup', data.markup, 0, 1000))}
    </div>
    <p class="calculation" id="suggestion" aria-live="polite"></p>
  </section>` : ''}`;
}

function renderPartners() {
  return `<section class="panel">
    <div class="section-heading"><div><h2>Cuentas y permisos</h2><p class="muted">Configura el acceso de cada socio.</p></div>
      ${button('Nuevo socio', 'partner', '', 'dark')}</div>
    ${rowList(['Correo', 'Estado', 'Permisos', 'Acciones'], data.partners.map(partner => [
      html(partner.email), partner.active ? status('Activo', 'good') : status('Desactivado', 'neutral'),
      partner.permissions.map(permission => html(accessLabels[permission])).join('<br>') || 'Sin permisos',
      button('Editar acceso', 'partner', partner.id),
    ]), 'Aún no has creado cuentas de socios.')}
  </section>`;
}

function renderSettings() {
  const labels = {
    payment: 'Información de pago manual',
    shipping: 'Envíos y entregas',
    warranty: 'Garantías y cambios',
    privacy: 'Política de privacidad',
    terms: 'Términos y condiciones',
  };
  return `<section class="panel">
    <div class="section-heading"><div><h2>Configuración</h2><p class="muted">Edita el recargo de la calculadora y los textos que verán tus clientes.</p></div></div>
    <form id="settings-form" class="form-grid">
      ${field('Recargo objetivo predeterminado (%)', numeric('markup', data.markup, 0, 1000), 'full narrow')}
      ${Object.entries(labels).map(([key, label]) => field(label, textarea(key, data.settings[key]), 'full')).join('')}
      <div class="full">${submit('Guardar configuración')}</div>
    </form>
  </section>`;
}

function updateCalculator() {
  const calculator = $('#calculator');
  const cost = calculator.querySelector('[name=cost]');
  const markup = calculator.querySelector('[name=markup]');
  const output = $('#suggestion');
  if (!cost.validity.valid || !markup.validity.valid) {
    output.textContent = 'Ingresa un costo y un porcentaje válidos.';
    return;
  }
  const price = Math.ceil(cost.valueAsNumber * (100 + markup.valueAsNumber) / 100);
  const profit = price - cost.valueAsNumber;
  output.textContent = `Precio sugerido: ${money(price)} · Utilidad bruta: ${money(profit)}${price ? ` · Margen sobre precio: ${percent.format(profit / price)}` : ''}`;
}

function showEditor(title, description, formId, fields, saveLabel, editorId = '') {
  content.innerHTML = `<h2 id="editor-title">${title}</h2>${description ? `<p class="muted editor-intro">${description}</p>` : ''}
    <form id="${formId}" data-id="${editorId}" class="form-grid">${fields}<div class="full">${submit(saveLabel)}</div></form>`;
  editor.showModal();
}

function editProduct(id) {
  const product = id ? productById(id) : {};
  const productFields = [
    field('Nombre', input('name', product.name, 'maxlength="100" required')),
    field('Categoría', input('category', product.category, 'maxlength="60" required list="known-categories"')),
    `<datalist id="known-categories">${[...new Set([...data.products.map(item => item.category), 'Vestidos', 'Conjuntos', 'Tops', 'Pantalones'])]
      .map(category => `<option value="${html(category)}"></option>`).join('')}</datalist>`,
    field('Descripción', textarea('description', product.description, 2500, 3), 'full'),
    field('Material', input('material', product.material, 'maxlength="200"')),
    field('Ajuste y medidas', input('fit', product.fit, 'maxlength="400"')),
    field('Precio (COP)', numeric('price', product.price, 1)),
    field('Precio anterior (opcional)', numeric('previous_price', product.previous_price, 1, 999999999, false)),
    has('finance') ? field('Costo unitario (COP)', numeric('cost', product.cost_known ? product.cost : '')) : '',
    field('Imagen actual o URL HTTPS', input('image', product.image === placeholderImage ? '' : product.image, 'maxlength="1200"'), 'full'),
    field('Subir foto (JPEG, PNG o WebP · hasta 3 MB)', '<input name="photo" type="file" accept="image/jpeg,image/png,image/webp">', 'full'),
  ];
  showEditor(id ? 'Editar artículo' : 'Nuevo artículo',
    !id && !has('finance') ? 'El artículo se guardará como borrador hasta que se registre el costo y se publique.' : '',
    'product-form', productFields.join(''), 'Guardar artículo', id);
}

function editStock(id) {
  const product = id ? data.products.find(item => item.sizes.some(size => size.id === id)) : undefined;
  const variant = product?.sizes.find(size => size.id === id);
  const options = data.products.map(item => `<option value="${item.id}">${html(item.name)}${item.active ? '' : ' (archivado o borrador)'}</option>`).join('');
  const fields = [
    variant ? field('Artículo', input('article', product.name, 'readonly')) :
      field('Artículo', `<select name="product" required><option value="">Selecciona un artículo</option>${options}</select>`),
    field('Talla', input('size', variant?.size, `maxlength="22" required ${variant ? 'readonly' : ''}`)),
    field('Existencias resultantes', numeric('stock', variant?.stock, 0, 999999)),
    field('Motivo del ajuste', input('reason', '', 'maxlength="200" required')),
  ];
  showEditor(variant ? 'Ajustar existencias' : 'Añadir talla', '', 'stock-form', fields.join(''), 'Guardar existencias', id);
}

function editSale() {
  const options = data.products.filter(item => item.active).flatMap(product => product.sizes.filter(size => size.stock).map(size =>
    `<option value="${size.id}" data-price="${product.price}" data-stock="${Math.min(size.stock, 9999)}">${html(product.name)} · ${html(size.size)} (${size.stock} disponibles)</option>`));
  const fields = [
    field('Artículo y talla', `<select name="variant" required><option value="">Selecciona una prenda</option>${options.join('')}</select>`, 'full'),
    field('Unidades', numeric('quantity', 1, 1, 9999)),
    field('Precio efectivo por unidad (COP)', numeric('price', '', 1)),
    field('Medio de pago', `<select name="method" required>${methods.map(method => `<option>${method}</option>`).join('')}</select>`),
    field('Nota (opcional)', input('note', '', 'maxlength="500"'), 'full'),
    '<p class="full calculation" id="sale-estimate" aria-live="polite"></p>',
  ];
  saleRequestId = crypto.randomUUID();
  showEditor('Registrar venta', 'Al guardar, las unidades se descuentan del inventario.', 'sale-form', fields.join(''), 'Marcar como vendida');
}

function updateSaleEstimate(form) {
  const chosen = form.elements.variant.selectedOptions[0];
  const output = $('#sale-estimate');
  const price = form.elements.price.valueAsNumber;
  const qty = form.elements.quantity.valueAsNumber;
  if (!chosen.value || !price || !qty) { output.textContent = ''; return; }
  const product = data.products.find(item => item.sizes.some(size => size.id === Number(chosen.value)));
  const profit = has('finance') ? (price - product.cost) * qty : null;
  output.textContent = `Total: ${money(price * qty)}${profit !== null ? ` · Utilidad bruta: ${money(profit)}` : ''}`;
}

function editPartner(id) {
  const partner = id ? data.partners.find(item => item.id === id) : { permissions: ['products'], active: 1 };
  showEditor(id ? 'Editar acceso' : 'Nuevo socio', 'Selecciona las acciones que esta cuenta puede realizar.', 'partner-form', [
    field('Correo', input('email', partner.email, 'maxlength="254" autocomplete="off" required', 'email'), 'full'),
    field(id ? 'Nueva contraseña (opcional)' : 'Contraseña de acceso', input('password', '', `minlength="12" maxlength="200" autocomplete="new-password" ${id ? '' : 'required'}`, 'password'), 'full'),
    `<fieldset class="access full"><legend>Permisos</legend>${Object.entries(accessLabels).map(([key, label]) =>
      `<label><input type="checkbox" name="permissions" value="${key}" ${partner.permissions.includes(key) ? 'checked' : ''}>${label}</label>`).join('')}</fieldset>`,
    `<label class="check full"><input type="checkbox" name="active" ${partner.active ? 'checked' : ''}>Cuenta activa</label>`,
  ].join(''), 'Guardar acceso', id);
}

function confirmChange(action, id) {
  if (action === 'void') {
    return showEditor('Anular venta', `La venta #${id} se anulará y las unidades volverán al inventario.`, 'void-form', '', 'Anular venta', id);
  }
  const product = productById(id);
  showEditor(action === 'archive' ? 'Archivar artículo' : 'Publicar artículo', html(product.name),
    'publish-form', `<input type="hidden" name="active" value="${action === 'publish'}">`,
    action === 'archive' ? 'Archivar artículo' : 'Publicar artículo', id);
}

async function loadDashboard() {
  try {
    data = await api('/panel');
  } catch (error) {
    if (error.status !== 401) throw error;
    data = undefined;
  }
  panel.hidden = !data;
  login.hidden = Boolean(data);
  $('#logout').hidden = !data;
  if (!data) return;
  $('#identity').textContent = `${owner() ? 'Propietaria' : 'Socio'} · ${data.user.email}`;
  selectSection(location.hash.slice(1));
}

async function submitEditor(form, fields) {
  const id = Number(form.dataset.id) || null;
  const values = Object.fromEntries(fields);
  switch (form.id) {
    case 'product-form': {
      const product = id && productById(id);
      const photo = fields.get('photo');
      delete values.photo;
      values.price = Number(values.price);
      values.previous_price = values.previous_price ? Number(values.previous_price) : null;
      if (has('finance')) values.cost = Number(values.cost);
      if (photo.size) {
        if (photo.size > 3 * 1024 * 1024) throw new Error('La imagen supera los 3 MB.');
        const uploaded = await api('/images', 'POST', { content: await fileBase64(photo) });
        values.image = uploaded.image;
        form.elements.image.value = uploaded.image;
        form.elements.photo.value = '';
      }
      if (product) values.revision = product.revision;
      await api(id ? `/products/${id}` : '/products', id ? 'PUT' : 'POST', values);
      return 'Artículo guardado.';
    }
    case 'stock-form': {
      const product = id ? data.products.find(item => item.sizes.some(size => size.id === id)) : productById(Number(values.product));
      const revision = id ? product.sizes.find(size => size.id === id).revision : null;
      await api(`/products/${product.id}/stock`, 'PUT', { ...values, stock: Number(values.stock), revision });
      return 'Existencias actualizadas.';
    }
    case 'sale-form': {
      await api('/sales', 'POST', { requestId: saleRequestId, variantId: Number(values.variant),
        price: Number(values.price), quantity: Number(values.quantity), method: values.method, note: values.note });
      return 'Venta registrada. Inventario actualizado.';
    }
    case 'partner-form': {
      await api(id ? `/partners/${id}` : '/partners', id ? 'PUT' : 'POST', {
        ...values, active: fields.has('active'), permissions: fields.getAll('permissions'),
      });
      return 'Acceso guardado.';
    }
    case 'void-form':
      await api(`/sales/${id}/void`, 'POST', {});
      return 'Venta anulada. Unidades devueltas al inventario.';
    case 'publish-form': {
      const active = values.active === 'true';
      await api(`/products/${id}/status`, 'PUT', { active, revision: productById(id).revision });
      return active ? 'Artículo publicado.' : 'Artículo archivado.';
    }
    default: throw new Error('No pudimos identificar el formulario.');
  }
}

function fileBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(new Error('No pudimos leer la imagen.'));
    reader.readAsDataURL(file);
  });
}

document.addEventListener('click', async event => {
  if (event.target.closest('#logout')) {
    try {
      await api('/logout', 'POST', {});
      notice.textContent = '';
      await loadDashboard();
    } catch (error) {
      notice.textContent = error.message;
    }
  }
  const action = event.target.closest('[data-action]');
  if (!action) return;
  notice.textContent = '';
  const id = Number(action.dataset.id);
  if (action.dataset.action === 'product') editProduct(id);
  if (['stock', 'variant'].includes(action.dataset.action)) editStock(id);
  if (action.dataset.action === 'sale') editSale();
  if (action.dataset.action === 'partner') editPartner(id);
  if (['archive', 'publish', 'void'].includes(action.dataset.action)) confirmChange(action.dataset.action, id);
});

document.addEventListener('input', event => {
  if (event.target.closest('#calculator')) {
    if (event.target.name === 'product' && event.target.value) {
      $('#calculator [name=cost]').value = productById(Number(event.target.value)).cost;
    }
    updateCalculator();
  }
  const sale = event.target.closest('#sale-form');
  if (sale) {
    if (event.target.name === 'variant') {
      const option = event.target.selectedOptions[0];
      sale.elements.price.value = option.dataset.price ?? '';
      sale.elements.quantity.max = option.dataset.stock ?? 9999;
    }
    updateSaleEstimate(sale);
  }
});

document.addEventListener('submit', async event => {
  const form = event.target;
  if (!form.id || form.method === 'dialog') return;
  event.preventDefault();
  const submitButton = form.querySelector('button[type=submit]');
  const message = $('.error', form);
  if (submitButton.disabled) return;
  submitButton.disabled = true;
  message.textContent = '';
  notice.textContent = '';
  const fields = new FormData(form);
  try {
    if (form.id === 'login-form') {
      await api('/login', 'POST', Object.fromEntries(fields));
      form.reset();
    } else if (form.id === 'settings-form') {
      await api('/settings', 'PUT', { ...Object.fromEntries(fields), markup: Number(fields.get('markup')) });
      notice.textContent = 'Configuración guardada.';
    } else {
      notice.textContent = await submitEditor(form, fields);
      editor.close();
    }
  } catch (error) {
    message.textContent = error.message;
    submitButton.disabled = false;
    return;
  }
  try {
    await loadDashboard();
  } catch {
    notice.textContent = 'Actualiza la página para ver los últimos datos.';
  } finally {
    submitButton.disabled = false;
  }
});

editor.addEventListener('cancel', event => {
  if ($('button[type=submit]:disabled', editor)) event.preventDefault();
});
editor.addEventListener('submit', event => {
  if (event.target.method === 'dialog' && $('button[type=submit]:disabled', editor)) event.preventDefault();
});
window.addEventListener('hashchange', () => {
  if (data) selectSection(location.hash.slice(1));
});

try {
  await loadDashboard();
} catch {
  notice.textContent = 'No pudimos conectar con el panel. Actualiza la página para volver a intentar.';
}
