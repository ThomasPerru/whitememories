/* Cart editing, local photo previews, order draft and optional server integration. */
(() => {
  'use strict';
  const studio = window.WhiteMemories;
  const container = document.querySelector('[data-cart-items]');
  const clear = document.querySelector('[data-clear-cart]');
  const form = document.querySelector('#order-form');
  const submit = form.querySelector('[data-submit-order]');
  const modeText = form.querySelector('[data-form-mode]');
  const result = form.querySelector('[data-form-result]');
  const draft = document.querySelector('#draft-dialog');
  const draftText = draft.querySelector('#draft-text');
  const draftStatus = draft.querySelector('[data-draft-status]');
  const photoInput = document.querySelector('#photos'); const photoPreview = document.querySelector('[data-photo-preview]'); const photoStatus = document.querySelector('[data-photo-status]');
  const themes = { history: "Исторические", cinema: "Кино", mono: "Чёрно-белые", retro: "Ретро", fairy: "Сказочные", business: "Деловые", restore: "Реставрация",  '': 'Нужна помощь с выбором', family: 'Семейная фотография', kids: 'Детская сказка', couple: 'Для двоих', portrait: 'Индивидуальный портрет', pet: 'Питомец', holiday: 'Праздничная фотосессия', other: 'Другая идея' };
  const deliveries = { digital: 'Цифровые файлы онлайн', courier: 'Доставка на такси по Новосибирску', discuss: 'Обсудим при согласовании' };
  let liveMode = false, photos = [], pending = false, lastPayload = '', lastRequestId = '';
  const el = (tag, cls, text) => { const element = document.createElement(tag); if (cls) element.className = cls; if (text !== undefined) element.textContent = text; return element; };
  function button(label, cls, text, click) { const b = el('button', cls, text); b.type = 'button'; b.setAttribute('aria-label', label); b.addEventListener('click', click); return b; }
  function renderCart() {
    const items = studio.getCart(); const focus = document.activeElement?.dataset?.cartFocus;
    container.replaceChildren(); clear.hidden = items.length === 0;
    if (!items.length) {
      const box = el('div', 'cart-empty');
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); icon.setAttribute('class', 'icon'); icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('fill', 'none'); icon.setAttribute('stroke', 'currentColor'); icon.setAttribute('stroke-width', '1.4'); icon.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', 'M3 3h3l3 13h11l2-10H7M9 20h.01M19 20h.01'); path.setAttribute('stroke-linecap', 'round'); icon.append(path);
      const content = el('div'); content.append(el('h3', '', 'Пока ничего не выбрано'), el('p', '', 'Добавьте пакет или изделие. Можно оставить заявку и без товаров в корзине.')); box.append(icon, content); container.append(box);
    }
    for (const item of items) {
      const product = studio.byId.get(item.id); if (!product) continue;
      const row = el('article', 'cart-item');
      const img = el('img', 'cart-thumb'); img.src = `assets/images/${product.image}.webp`; img.alt = ''; img.width = 64; img.height = 64; img.loading = 'lazy';
      const info = el('div', 'cart-item-info'); info.append(el('h3', '', product.name), el('p', '', `${studio.format(product.price)} / ${product.unit}`));
      const qty = el('div', 'qty-controls'); qty.setAttribute('role', 'group'); qty.setAttribute('aria-label', `Количество: ${product.name}`);
      const minus = button(`Уменьшить количество: ${product.name}`, '', '−', () => studio.setQty(item.id, item.qty - 1)); minus.dataset.cartFocus = item.id + '-minus';
      const amount = el('span', '', String(item.qty)); amount.setAttribute('aria-label', 'Количество');
      const plus = button(`Увеличить количество: ${product.name}`, '', '+', () => studio.setQty(item.id, item.qty + 1)); plus.disabled = item.qty >= studio.MAX_QTY; plus.dataset.cartFocus = item.id + '-plus'; qty.append(minus, amount, plus); info.append(qty);
      const end = el('div', 'cart-item-end'); end.append(el('strong', '', studio.format(product.price * item.qty))); const remove = button(`Удалить: ${product.name}`, 'remove-button', 'Удалить', () => studio.setQty(item.id, 0)); remove.dataset.cartFocus = item.id + '-remove'; end.append(remove); row.append(img, info, end); container.append(row);
    }
    const amounts = studio.totals(items);
    const printed = items.some(item => studio.byId.get(item.id)?.category !== 'digital');
    const digitalDelivery = form.querySelector('input[name="delivery"][value="digital"]');
    const courierDelivery = form.querySelector('input[name="delivery"][value="courier"]');
    digitalDelivery.disabled = printed;
    if (printed && digitalDelivery.checked) courierDelivery.checked = true;
    form.querySelector('[data-local-print-note]').hidden = !printed;
    document.querySelector('[data-total-digital]').textContent = studio.format(amounts.digital);
    document.querySelector('[data-auto-photo]').hidden = !amounts.autoPhoto;
    document.querySelector('[data-total-print]').textContent = studio.format(amounts.print);
    document.querySelector('[data-total-all]').textContent = studio.format(amounts.all);
    if (focus) { const replacement = [...container.querySelectorAll('[data-cart-focus]')].find(node => node.dataset.cartFocus === focus && !node.disabled); if (replacement) replacement.focus({ preventScroll: true }); }
  }
  document.addEventListener('studio:cartchange', renderCart); renderCart();
  clear.addEventListener('click', () => { studio.setCart([]); studio.toast('Корзина очищена'); });
  const params = new URLSearchParams(location.search); const theme = params.get('theme');
  if (theme && Object.hasOwn(themes, theme)) form.elements.theme.value = theme;
  const idea = params.get('idea'); if (idea) form.elements.message.value = `Понравился образ: «${idea.slice(0, 100)}». `;

  function renderPhotos() {
    photoPreview.replaceChildren(); photos.forEach((photo, index) => {
      const tile = el('div', 'photo-tile'); const img = el('img'); img.src = photo.url; img.alt = `Локальное превью ${index + 1}`;
      const remove = button(`Убрать фотографию ${index + 1}`, '', '×', () => { URL.revokeObjectURL(photo.url); photos = photos.filter(p => p !== photo); renderPhotos(); photoStatus.textContent = `Выбрано: ${photos.length}`; }); tile.append(img, remove); photoPreview.append(tile);
    });
  }
  photoInput.addEventListener('change', () => {
    const rejected = [];
    for (const file of photoInput.files) {
      if (photos.length >= 10) { rejected.push('максимум 10 файлов'); break; }
      if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024 || file.size === 0) { rejected.push('неподходящий формат или размер'); continue; }
      if (photos.some(p => p.name === file.name && p.size === file.size && p.modified === file.lastModified)) continue;
      photos.push({ name: file.name, size: file.size, modified: file.lastModified, url: URL.createObjectURL(file) });
    }
    photoInput.value = ''; renderPhotos(); photoStatus.textContent = `Выбрано: ${photos.length}${rejected.length ? '. Не добавлены некоторые файлы: ' + [...new Set(rejected)].join(', ') : ''}. Фото остаются на устройстве.`;
  });
  window.addEventListener('pagehide', event => { if (!event.persisted) photos.forEach(photo => URL.revokeObjectURL(photo.url)); });
  function setResult(message, error = false) { result.textContent = message; result.classList.toggle('is-error', error); result.hidden = !message; }
  async function getMode() {
    if (!['http:', 'https:'].includes(location.protocol)) return;
    try {
      const res = await fetch('api/status', { cache: 'no-store', signal: AbortSignal.timeout(3000) });
      if (!res.ok) return; const data = await res.json();
      liveMode = data.ordersEnabled === true;
      if (liveMode) { submit.firstChild.textContent = 'Отправить заявку '; modeText.textContent = 'Заявка будет отправлена студии для согласования. Фото не отправляются.'; }
    } catch { /* static hosting or offline remains explicit draft mode */ }
  }
  getMode();
  function contactIsValid(value) { return /^@[A-Za-z0-9_]{5,32}$/.test(value) || (/^[+\d\s()\-]+$/.test(value) && value.replace(/\D/g,'').length >= 7 && value.replace(/\D/g,'').length <= 15); }
  function buildPayload() {
    const data = new FormData(form);
    return { name: String(data.get('name') || '').trim(), contact: String(data.get('contact') || '').trim(), theme: String(data.get('theme') || ''), people: data.get('people') ? Number(data.get('people')) : null, message: String(data.get('message') || '').trim(), delivery: String(data.get('delivery') || 'discuss'), localPrint: ['courier','discuss'].includes(data.get('delivery')), consentVersion: '2026-12-07-draft', consent: data.get('consent') === 'on', rights: data.get('rights') === 'on', items: studio.getCart() };
  }
  function draftFor(data) {
    const summary = studio.totals(data.items);
    const lines = data.items.map(item => { const p = studio.byId.get(item.id); return `• ${p.name} × ${item.qty} — ${studio.format(p.price * item.qty)}`; });
    if (summary.autoPhoto) lines.unshift(`• Один новый портрет (для подарков) — ${studio.format(summary.digital)}`);
    return ['WHITE MEMORIES — черновик заявки', '', `Имя: ${data.name}`, `Контакт: ${data.contact}`, `Тема: ${themes[data.theme] || themes.other}`, `Участники: ${data.people ?? 'Уточнить'}`, `Получение: ${deliveries[data.delivery]}`, '', 'Позиции:', ...(lines.length ? lines : ['Индивидуальный запрос']), '', `Предварительно: ${studio.format(summary.all)} (без доставки и дополнительных работ)`, '', `Пожелания: ${data.message || 'Обсудить'}`, '', `Разрешение на использование фотографий: ${data.rights ? 'подтверждено' : 'нет'}`, 'Исходники будут переданы отдельно после согласования.', 'Заявка ещё не отправлена. Оплата после согласования.'].join('\n');
  }
  function showDraft(data) { draftText.value = draftFor(data); draftStatus.textContent = ''; draft.showModal(); draft.querySelector('[data-draft-close]').focus(); }
  draft.querySelector('[data-draft-close]').addEventListener('click', () => draft.close());
  draft.querySelector('[data-draft-download]').addEventListener('click', () => { const url = URL.createObjectURL(new Blob([draftText.value], { type: 'text/plain;charset=utf-8' })); const a = document.createElement('a'); a.href = url; a.download = 'white-memories-order.txt'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); draftStatus.textContent = 'Файл сформирован. Заявка не отправлена.'; });
  draft.querySelector('[data-draft-copy]').addEventListener('click', async () => { try { await navigator.clipboard.writeText(draftText.value); draftStatus.textContent = 'Текст скопирован.'; } catch { draftText.focus(); draftText.select(); draftStatus.textContent = 'Выделен текст заявки. Нажмите Ctrl+C или «Копировать».'; } });
  draft.addEventListener('close', () => submit.focus());
  form.elements.contact.addEventListener('input', () => form.elements.contact.setCustomValidity(''));
  form.elements.name.addEventListener('input', () => form.elements.name.setCustomValidity(''));
  form.elements.message.addEventListener('input', () => form.elements.message.setCustomValidity(''));
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (pending) return; setResult('');
    const data = buildPayload();
    if (data.name.length < 2) { form.elements.name.setCustomValidity('Введите имя (не менее двух символов).'); form.elements.name.reportValidity(); return; }
    if (!contactIsValid(data.contact)) { form.elements.contact.setCustomValidity('Введите номер телефона или Telegram в формате @username.'); form.elements.contact.reportValidity(); return; }
    if (!data.items.length && data.message.length < 5) { form.elements.message.setCustomValidity('Опишите идею (от 5 символов) или добавьте товар в корзину.'); form.elements.message.reportValidity(); return; }
    if (data.items.some(item => studio.byId.get(item.id)?.category !== 'digital') && !data.localPrint) { setResult('Подтвердите получение печати в Новосибирске.', true); return; }
    if (!form.reportValidity() || !data.consent || !data.rights) return;
    if (!liveMode) { showDraft(data); return; }
    const signature = JSON.stringify(data);
    if (signature !== lastPayload || !lastRequestId) { lastPayload = signature; lastRequestId = crypto.randomUUID(); }
    pending = true; submit.disabled = true; submit.setAttribute('aria-busy', 'true');
    try {
      const response = await fetch('api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...data, requestId: lastRequestId }), signal: AbortSignal.timeout(15000) });
      const output = await response.json();
      if (!response.ok || output.ok !== true) throw new Error(output.message || 'Не удалось отправить заявку.');
      setResult(`Заявка №${output.orderId} отправлена. Студия свяжется с вами для согласования. Оплата не списывалась.`);
      studio.setCart([]); form.reset(); renderCart(); photos.forEach(p => URL.revokeObjectURL(p.url)); photos = []; renderPhotos(); photoStatus.textContent = ''; lastPayload = lastRequestId = '';
    } catch (error) { setResult(`${error.message || 'Не удалось получить подтверждение от сервера.'} Проверьте соединение и повторите отправку.`, true); }
    finally { pending = false; submit.disabled = false; submit.removeAttribute('aria-busy'); }
  });
})();
