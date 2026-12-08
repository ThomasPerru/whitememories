/* Shared navigation, catalog controls, and local cart. No frameworks. */
(() => {
  'use strict';
  const catalog = Array.isArray(window.STUDIO_CATALOG) ? window.STUDIO_CATALOG : [];
  const byId = new Map(catalog.map(product => [product.id, product]));
  const storageKey = 'white-memories-cart-v1';
  const MAX_QTY = 20;
  const currency = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 });
  const format = amount => currency.format(amount);
  function normalize(value) {
    if (!Array.isArray(value)) return [];
    const quantities = new Map();
    value.forEach(item => {
      if (!item || !byId.has(item.id) || !Number.isInteger(item.qty) || item.qty <= 0) return;
      quantities.set(item.id, Math.min(MAX_QTY, (quantities.get(item.id) || 0) + item.qty));
    });
    return [...quantities].map(([id, qty]) => ({ id, qty }));
  }
  function load() {
    try { return normalize(JSON.parse(localStorage.getItem(storageKey) || '[]')); }
    catch { return []; }
  }
  let cart = load();
  function getCart() { return cart.map(item => ({ ...item })); }
  function totals(items = cart) {
    const result = { digital: 0, print: 0, all: 0, qty: 0 };
    for (const { id, qty } of items) {
      const p = byId.get(id); if (!p) continue;
      result[p.category === 'digital' ? 'digital' : 'print'] += p.price * qty;
      result.qty += qty;
    }
    result.autoPhoto = result.print > 0 && result.digital === 0;
    if (result.autoPhoto) result.digital = byId.get('digital-1').price;
    result.all = result.digital + result.print; return result;
  }
  function refreshCounts() {
    const count = totals().qty;
    document.querySelectorAll('[data-cart-count]').forEach(node => { node.textContent = String(count); });
    document.querySelectorAll('.cart-link').forEach(node => { node.setAttribute('aria-label', `Корзина, позиций: ${count}`); });
  }
  function setCart(value) {
    cart = normalize(value);
    try { localStorage.setItem(storageKey, JSON.stringify(cart)); } catch { /* current-page cart remains available */ }
    refreshCounts(); document.dispatchEvent(new CustomEvent('studio:cartchange'));
  }
  function setQty(id, qty) {
    if (!byId.has(id) || !Number.isInteger(qty)) return;
    const next = getCart().filter(item => item.id !== id);
    if (qty > 0) next.push({ id, qty: Math.min(MAX_QTY, qty) });
    // Keep product ordering stable while changing quantities.
    const oldOrder = new Map(cart.map((item, index) => [item.id, index]));
    next.sort((a, b) => (oldOrder.get(a.id) ?? cart.length) - (oldOrder.get(b.id) ?? cart.length));
    setCart(next);
  }
  function add(id) {
    const product = byId.get(id); if (!product) return false;
    const old = cart.find(item => item.id === id)?.qty || 0;
    if (old >= MAX_QTY) { toast('Максимум 20 единиц одного товара. Больший тираж обсудим отдельно.'); return false; }
    setQty(id, old + 1); toast(`${product.name} — в корзине`); return true;
  }
  let toastTimer;
  function toast(message) {
    const node = document.querySelector('.toast'); if (!node) return;
    node.querySelector('[data-toast-text]').textContent = message;
    node.hidden = false; clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { node.hidden = true; }, 3300);
  }
  window.WhiteMemories = Object.freeze({ byId, getCart, totals, setQty, setCart, add, format, toast, MAX_QTY });
  refreshCounts();
  window.addEventListener('storage', event => { if (event.key === storageKey || event.key === null) { cart = load(); refreshCounts(); document.dispatchEvent(new CustomEvent('studio:cartchange')); } });

  const menu = document.querySelector('.menu-toggle'); const nav = document.querySelector('.site-nav');
  if (menu && nav) {
    function closeMenu(restore = false) { nav.classList.remove('open'); menu.setAttribute('aria-expanded', 'false'); menu.setAttribute('aria-label', 'Открыть меню'); if (restore) menu.focus(); }
    menu.addEventListener('click', () => {
      if (menu.getAttribute('aria-expanded') === 'true') closeMenu();
      else { nav.classList.add('open'); menu.setAttribute('aria-expanded', 'true'); menu.setAttribute('aria-label', 'Закрыть меню'); }
    });
    nav.addEventListener('click', event => { if (event.target.closest('a')) closeMenu(); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && nav.classList.contains('open')) closeMenu(true); });
    document.addEventListener('click', event => { if (!event.target.closest('.site-header')) closeMenu(); });
    matchMedia('(min-width: 921px)').addEventListener('change', event => { if (event.matches) closeMenu(); });
  }
  document.querySelectorAll('[data-year]').forEach(node => { node.textContent = String(new Date().getFullYear()); });
  document.querySelectorAll('[data-add]').forEach(button => {
    button.addEventListener('click', () => { const variant = button.closest('.product-card')?.querySelector('[data-product-variant]'); add(variant?.value || button.dataset.add); });
  });
  document.querySelectorAll('[data-product-variant]').forEach(select => {
    select.addEventListener('change', () => { const product = byId.get(select.value); if (product) { const card = select.closest('.product-card'); card.querySelector('[data-product-price]').textContent = format(product.price + byId.get('digital-1').price); } });
  });
  // Photo configurator: physical dimensions are relevant only when printing.
  document.querySelectorAll('[data-photo-config]').forEach(config => {
    const mode = () => config.querySelector('input[name="photo-mode"]:checked').value;
    const options = config.querySelector('[data-photo-options]');
    const select = config.querySelector('[data-photo-format]');
    const quantity = config.querySelector('[data-photo-qty]');
    const qty = () => Math.min(MAX_QTY, Math.max(1, Math.trunc(Number(quantity.value) || 1)));
    function update() {
      const printed = mode() === 'print'; const product = byId.get(select.value);
      const print = printed ? product.price * qty() : 0;
      options.hidden = !printed;
      config.querySelector('[data-photo-cost-row]').hidden = !printed;
      config.querySelector('[data-photo-cost]').textContent = format(print);
      config.querySelector('[data-photo-total]').textContent = format(byId.get('digital-1').price + print);
      config.querySelector('[data-photo-note]').textContent = printed ? 'Цена одного нового кадра и выбранных отпечатков. В общей корзине уже выбранный кадр не оплачивается повторно. Рамка и доставка отдельно; только Новосибирск.' : 'Готовый файл высокого разрешения для самостоятельной печати. Цена за один новый тематический кадр.';
    }
    config.addEventListener('change', () => { quantity.value=String(qty()); update(); });
    quantity.addEventListener('input',update);
    config.querySelector('[data-photo-add]').addEventListener('click', () => {
      if(mode()==='digital') { add('digital-1'); return; }
      const product = byId.get(select.value); const old = getCart().find(item=>item.id===product.id)?.qty || 0;
      if(old+qty()>MAX_QTY) { toast('Максимум 20 единиц одного товара. Больший тираж обсудим отдельно.'); return; }
      setQty(product.id,old+qty()); toast(`${product.name} × ${qty()} — в корзине`);
    });
    update();
  });
  const filterGroup = document.querySelector('[data-filter-group="products"]');
  if (filterGroup) {
    const buttons = [...filterGroup.querySelectorAll('[data-filter]')];
    const cards = [...document.querySelectorAll('[data-product-grid] [data-category]')];
    function filter(key) {
      const selected = buttons.some(b => b.dataset.filter === key) ? key : 'all';
      buttons.forEach(b => { const active = b.dataset.filter === selected; b.classList.toggle('active', active); b.setAttribute('aria-pressed', String(active)); });
      cards.forEach(card => { card.hidden = selected !== 'all' && card.dataset.category !== selected; });
      document.querySelector('[data-product-count]').textContent = `Форматов: ${cards.filter(card => !card.hidden).length}`;
      if (['http:', 'https:'].includes(location.protocol)) { const u = new URL(location.href); selected === 'all' ? u.searchParams.delete('type') : u.searchParams.set('type', selected); history.replaceState(null, '', u); }
    }
    buttons.forEach(button => button.addEventListener('click', () => filter(button.dataset.filter)));
    filter(new URLSearchParams(location.search).get('type') || 'all');
  }
})();
