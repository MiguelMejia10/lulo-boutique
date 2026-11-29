import { $, api, html, instagram, money } from './shared.js';

const labels = {
  payment: ['Información de pago', 'Escríbenos por Instagram para confirmar disponibilidad, total y medios de pago.'],
  privacy: ['Política de privacidad', 'Tu selección se guarda en este navegador. Para consultas sobre el tratamiento de datos, escribe a la boutique.'],
  terms: ['Términos y condiciones', 'Consulta con la boutique las condiciones vigentes antes de coordinar tu compra.'],
  shipping: ['Envíos seguros', 'Confirma cobertura, costo y fecha de entrega con la boutique.'],
  warranty: ['Garantía', 'Consulta las condiciones de garantía de tu prenda con la boutique.'],
};
const bagKey = 'lulo-bag-v1';
const bag = $('#bag');
const detail = $('#detail');
const information = $('#information');
const productsContainer = $('#products');
const search = $('#search');
const filters = $('#filters');
let products = [];
let settings = {};
let category = '';
let selection = storedSelection();
let activeProduct;
let paymentStage = false;

function storedSelection() {
  try {
    const value = JSON.parse(localStorage.getItem(bagKey));
    return Array.isArray(value) ? value.filter(item => Number.isSafeInteger(item?.id) &&
      Number.isSafeInteger(item.quantity) && item.quantity > 0 && item.quantity <= 99) : [];
  } catch {
    return [];
  }
}

function saveSelection() {
  try {
    localStorage.setItem(bagKey, JSON.stringify(selection));
  } catch { /* The bag remains available for this visit. */ }
}

function normalize(text) {
  return text.toLocaleLowerCase('es-CO').normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

function categories() {
  return [...new Set(products.map(product => product.category))];
}

const productImage = (product, loading = 'lazy') =>
  `<img src="${html(product.image)}" alt="${html(product.name)}" loading="${loading}" width="414" height="941">`;

function price(product) {
  return `<span class="price">${money(product.price)}</span>${product.previous_price ? ` <s>${money(product.previous_price)}</s>` : ''}`;
}

function renderCatalog() {
  const query = normalize(search.value.trim());
  const matches = products.filter(product => (!category || product.category === category) &&
    (!query || normalize([product.name, product.category, product.description, product.material, product.fit,
      ...product.sizes.map(item => item.size)].join(' ')).includes(query)));
  $('#result-count').textContent = `${matches.length} ${matches.length === 1 ? 'prenda' : 'prendas'}`;
  for (const button of filters.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.category === category));
  }
  productsContainer.innerHTML = matches.length ? matches.map(product => {
    const available = product.sizes.some(size => size.available);
    const discount = product.previous_price && Math.round((1 - product.price / product.previous_price) * 100);
    return `<article class="product">
      <button class="product-photo" type="button" data-product="${product.id}" aria-label="Ver ${html(product.name)}">
        ${productImage(product)}
        ${discount ? `<span class="badge">−${discount}%</span>` : ''}
        ${product.demo ? '<span class="sample">Muestra</span>' : ''}
      </button>
      <div class="product-copy">
        <p class="product-category">${html(product.category)}</p>
        <h3><button type="button" data-product="${product.id}">${html(product.name)}</button></h3>
        <p class="prices">${price(product)}</p>
        <button class="button outline" type="button" data-product="${product.id}">${available ? 'Agregar al carrito' : 'Ver detalles · Agotado'}</button>
      </div>
    </article>`;
  }).join('') : '<div class="empty"><p>No encontramos prendas con esta selección.</p><button class="text-button" type="button" id="clear-filters">Limpiar filtros</button></div>';
}

function changeCategory(value) {
  category = value;
  renderCatalog();
}

function openProduct(id) {
  const product = products.find(item => item.id === id);
  if (!product) return;
  activeProduct = product;
  const informationRows = [['Material', product.material], ['Ajuste y medidas', product.fit]].filter(([, value]) => value);
  $('#detail-content').innerHTML = `<div class="detail-photo">${productImage(product, 'eager')}</div>
    <div class="detail-copy">
      <p class="eyebrow">${html(product.category)}${product.demo ? ' · ARTÍCULO DE MUESTRA' : ''}</p>
      <h2 id="detail-title">${html(product.name)}</h2>
      <p class="prices">${price(product)}</p>
      <p class="preserve">${html(product.description)}</p>
      ${informationRows.length ? `<dl>${informationRows.map(([label, value]) => `<dt>${label}</dt><dd>${html(value)}</dd>`).join('')}</dl>` : ''}
      ${product.sizes.some(item => item.available) ? `
        <form id="add-item">
          <fieldset class="sizes"><legend>Selecciona tu talla</legend><div>
            ${product.sizes.map(item => `<label class="size"><input type="radio" name="variant" value="${item.id}" ${item.available ? 'required' : 'disabled'}>
              <span>${html(item.size)}${item.available ? '' : ' · Agotada'}</span></label>`).join('')}
          </div></fieldset>
          <button type="submit" class="button dark">Agregar al carrito</button>
        </form>` : '<p class="muted">Actualmente agotado.</p>'}
    </div>`;
  detail.showModal();
}

function bagItems() {
  const variants = new Map(products.flatMap(product => product.sizes.map(size => [size.id, { product, size }])));
  return selection.flatMap(item => {
    const variant = variants.get(item.id);
    return variant?.size.available ? [{ ...variant, ...item }] : [];
  });
}

function subtotal(items) {
  return items.reduce((total, item) => total + item.quantity * item.product.price, 0);
}

function updateBagCount() {
  const count = selection.reduce((total, item) => total + item.quantity, 0);
  $('#bag-count').textContent = count;
  $('#open-bag').setAttribute('aria-label', `Abrir bolsa, ${count} ${count === 1 ? 'artículo' : 'artículos'}`);
}

function renderBag() {
  const items = bagItems();
  const content = $('#bag-content');
  if (paymentStage && items.length) {
    content.innerHTML = `<div class="checkout">
      <button type="button" class="text-button" data-bag="back">Volver a mi bolsa</button>
      <h3>Finalizar compra</h3>
      <p class="muted">El pago en línea estará disponible más adelante. Confirma el pedido con la boutique antes de enviar dinero.</p>
      <p class="preserve payment-copy">${html(settings.payment || labels.payment[1])}</p>
      <p class="subtotal"><span>Subtotal estimado</span><strong>${money(subtotal(items))}</strong></p>
      <button class="button outline" type="button" data-bag="copy">Copiar resumen del pedido</button>
      <p id="copy-status" role="status"></p>
      <a class="button dark" href="${instagram}" target="_blank" rel="noopener">Contactar por Instagram</a>
    </div>`;
    return;
  }
  content.innerHTML = items.length ? `<ul class="bag-items">${items.map(({ product, size, id, quantity }) => `<li>
      <div class="bag-photo">${productImage(product)}</div>
      <div><strong>${html(product.name)}</strong><p class="muted">Talla ${html(size.size)} · ${money(product.price)}</p>
        <div class="quantity" aria-label="Cantidad de ${html(product.name)}">
          <button type="button" data-bag="less" data-variant="${id}" aria-label="Reducir cantidad" ${quantity <= 1 ? 'disabled' : ''}>−</button>
          <span>${quantity}</span>
          <button type="button" data-bag="more" data-variant="${id}" aria-label="Aumentar cantidad" ${quantity >= 99 ? 'disabled' : ''}>+</button>
        </div>
        <button type="button" class="text-button" data-bag="remove" data-variant="${id}">Quitar</button>
      </div>
    </li>`).join('')}</ul>
    <div class="drawer-summary">
      <p class="subtotal"><span>Subtotal</span><strong>${money(subtotal(items))}</strong></p>
      <p class="muted">Disponibilidad y envío por confirmar con la boutique.</p>
      <button type="button" class="button dark" data-bag="checkout">Finalizar compra</button>
    </div>` : '<div class="empty"><p>Tu bolsa está vacía.</p><form method="dialog"><button class="button dark">Seguir explorando</button></form></div>';
}

function openBag() {
  paymentStage = false;
  renderBag();
  bag.showModal();
}

document.addEventListener('click', async event => {
  const categoryButton = event.target.closest('[data-category]');
  if (categoryButton) changeCategory(categoryButton.dataset.category);
  if (event.target.closest('#clear-filters')) {
    search.value = '';
    changeCategory('');
    search.focus();
  }
  const product = event.target.closest('[data-product]');
  if (product) openProduct(Number(product.dataset.product));
  if (event.target.closest('#open-bag')) openBag();
  const info = event.target.closest('[data-info]')?.dataset.info;
  if (info && labels[info]) {
    $('#info-title').textContent = labels[info][0];
    $('#info-text').textContent = settings[info] || labels[info][1];
    information.showModal();
  }
  const action = event.target.closest('[data-bag]');
  if (!action) return;
  const id = Number(action.dataset.variant);
  const item = selection.find(entry => entry.id === id);
  switch (action.dataset.bag) {
    case 'checkout': paymentStage = true; break;
    case 'back': paymentStage = false; break;
    case 'less': if (item) item.quantity = Math.max(1, item.quantity - 1); break;
    case 'more': if (item) item.quantity = Math.min(99, item.quantity + 1); break;
    case 'remove': selection = selection.filter(entry => entry.id !== id); break;
    case 'copy': {
      const items = bagItems();
      const text = ['Hola, quisiera confirmar este pedido de Lulo Boutique.',
        ...items.map(({ product, size, quantity }) => `• ${product.name}, talla ${size.size} × ${quantity}`),
        `Subtotal estimado: ${money(subtotal(items))} COP.`].join('\n');
      try {
        await navigator.clipboard.writeText(text);
        $('#copy-status').textContent = 'Resumen copiado.';
      } catch {
        $('#copy-status').textContent = text;
      }
      return;
    }
  }
  saveSelection();
  updateBagCount();
  renderBag();
  const replacedAction = [...bag.querySelectorAll('[data-bag]')].find(button => !button.disabled && button.dataset.bag === action.dataset.bag && button.dataset.variant === action.dataset.variant);
  (replacedAction ?? bag.querySelector('[data-bag="back"], [data-bag="checkout"], .close')).focus();
});

detail.addEventListener('submit', event => {
  if (event.target.id !== 'add-item') return;
  event.preventDefault();
  const id = Number(new FormData(event.target).get('variant'));
  if (!activeProduct.sizes.some(item => item.id === id && item.available)) return;
  const item = selection.find(entry => entry.id === id);
  if (item) item.quantity = Math.min(99, item.quantity + 1);
  else selection.push({ id, quantity: 1 });
  saveSelection();
  updateBagCount();
  detail.close();
  openBag();
  $('#announcement').textContent = `${activeProduct.name} está en tu bolsa.`;
});

for (const dialog of [bag, detail, information]) {
  dialog.addEventListener('click', event => {
    if (event.target === dialog) {
      const bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
    }
  });
}

search.addEventListener('input', () => { category = ''; renderCatalog(); });
$('.search').addEventListener('submit', event => {
  event.preventDefault();
  $('#catalogo').scrollIntoView();
});

try {
  ({ products, settings } = await api('/catalog'));
  const valid = new Set(bagItems().map(item => item.id));
  selection = selection.filter(item => valid.has(item.id));
  saveSelection();
  updateBagCount();
  const options = categories();
  $('#nav-categories').innerHTML = options.slice(0, 4).map(name =>
    `<a href="#catalogo" data-category="${html(name)}">${html(name)}</a>`).join('');
  filters.innerHTML = ['', ...options].map(name =>
    `<button type="button" class="chip" data-category="${html(name)}" aria-pressed="false">${html(name || 'Todas las prendas')}</button>`).join('');
  renderCatalog();
} catch {
  productsContainer.innerHTML = '<div class="empty"><p>No pudimos cargar el catálogo.</p><a class="button outline" href="/">Volver a intentar</a></div>';
}
