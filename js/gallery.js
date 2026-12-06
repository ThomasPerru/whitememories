/* Gallery filtering and accessible native dialog. */
(() => {
  'use strict';
  const group = document.querySelector('[data-filter-group="gallery"]');
  const cards = [...document.querySelectorAll('[data-gallery-grid] .gallery-card')];
  const filters = [...group.querySelectorAll('[data-filter]')];
  const dialog = document.querySelector('#gallery-dialog');
  const lightboxImage = dialog.querySelector('[data-lightbox-image]');
  const prev = dialog.querySelector('[data-lightbox-prev]'); const next = dialog.querySelector('[data-lightbox-next]');
  let activeIndex = 0, visible = [], lastTrigger = null;
  const currentTheme = () => filters.find(b => b.getAttribute('aria-pressed') === 'true')?.dataset.filter || 'all';
  function filter(key) {
    const selected = filters.some(b => b.dataset.filter === key) ? key : 'all';
    filters.forEach(button => { const active = button.dataset.filter === selected; button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active)); });
    cards.forEach(card => { card.hidden = selected !== 'all' && !card.dataset.category.split(' ').includes(selected); });
    visible = cards.filter(card => !card.hidden).map(card => card.querySelector('.gallery-open'));
    document.querySelector('[data-gallery-count]').textContent = `Работ: ${visible.length}`;
    if (['http:', 'https:'].includes(location.protocol)) { const u = new URL(location.href); selected === 'all' ? u.searchParams.delete('theme') : u.searchParams.set('theme', selected); history.replaceState(null, '', u); }
  }
  function display(index) {
    if (!visible.length) return;
    activeIndex = (index + visible.length) % visible.length;
    const item = visible[activeIndex];
    lightboxImage.src = item.dataset.image; lightboxImage.alt = item.querySelector('img').alt;
    dialog.querySelector('#lightbox-title').textContent = item.dataset.title;
    dialog.querySelector('[data-lightbox-caption]').textContent = item.dataset.caption;
    dialog.querySelector('[data-lightbox-count]').textContent = `${activeIndex + 1} / ${visible.length}`;
    prev.disabled = next.disabled = visible.length < 2;
    const theme = currentTheme() === 'all' ? item.closest('.gallery-card').dataset.category.split(' ')[0] : currentTheme();
    dialog.querySelector('[data-lightbox-order]').href = 'order.html?' + new URLSearchParams({ theme, idea: item.dataset.title });
  }
  filters.forEach(button => button.addEventListener('click', () => filter(button.dataset.filter)));
  cards.forEach(card => { const button = card.querySelector('.gallery-open'); button.addEventListener('click', () => { lastTrigger = button; display(visible.indexOf(button)); dialog.showModal(); dialog.querySelector('[data-lightbox-close]').focus(); }); });
  prev.addEventListener('click', () => display(activeIndex - 1)); next.addEventListener('click', () => display(activeIndex + 1));
  dialog.querySelector('[data-lightbox-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('keydown', event => { if (event.key === 'ArrowLeft') { event.preventDefault(); display(activeIndex - 1); } if (event.key === 'ArrowRight') { event.preventDefault(); display(activeIndex + 1); } });
  dialog.addEventListener('click', event => { if (event.target !== dialog) return; const rect = dialog.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close(); });
  dialog.addEventListener('close', () => lastTrigger?.focus());
  filter(new URLSearchParams(location.search).get('theme') || 'all');
})();
