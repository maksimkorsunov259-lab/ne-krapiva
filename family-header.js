// Reserve the removed height above the sticky bar so the diary stays in place.
(() => {
  const bar = document.querySelector('.family-topbar, .sticky');
  if (!bar || !('IntersectionObserver' in window)) return;
  const space = document.createElement('div');
  const marker = document.createElement('div');
  space.className = 'family-header-space';
  space.setAttribute('aria-hidden', 'true');
  space.append(marker);
  bar.before(space);

  // Use the rendered text size, including the browser's text scaling.
  if ('ResizeObserver' in window) {
    const layout = new ResizeObserver(() => {
      const control = bar.querySelector('.family-patient-row button');
      if (!control) return;
      const font = parseFloat(getComputedStyle(control).fontSize);
      const width = bar.clientWidth;
      bar.style.setProperty('--family-bar-height', bar.offsetHeight + 'px');
      document.body.classList.toggle('family-large-text', font > 17 && width < 24 * font);
      document.body.classList.toggle('family-stack-patient', width < 16.5 * font);
    });
    layout.observe(bar);
    const brand = document.querySelector('.family-brand-row');
    if (brand) layout.observe(brand);
  }

  // Wait until even the large-text controls have scrolled past the marker.
  const observer = new IntersectionObserver(entries => {
    const entry = entries[entries.length - 1];
    const compact = !entry.isIntersecting && entry.boundingClientRect.top < 0;
    if (compact === bar.classList.contains('family-compact')) return;
    const full = bar.getBoundingClientRect().height;
    bar.classList.toggle('family-compact', compact);
    space.style.height = compact ? Math.max(0, full - bar.getBoundingClientRect().height) + 'px' : '';
  }, {rootMargin: '184px 0px 0px'});
  observer.observe(marker);
})();
