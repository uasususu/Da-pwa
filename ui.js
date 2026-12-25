export const haptic = () => navigator.vibrate?.(10);

export function openSheet(id) {
  const el = document.getElementById(id);
  el.inert = false;
  el.classList.add('open');
  el.querySelector('[data-close]').focus({ preventScroll: true });
}

export function closeSheet(el) {
  el.classList.remove('open');
  el.inert = true;
}

document.addEventListener('click', (e) => {
  const tab = e.target.closest('[data-tab]');
  if (tab) {
    document.querySelectorAll('.screen').forEach((s) => (s.hidden = s.id !== tab.dataset.tab));
    document.querySelectorAll('[data-tab]').forEach((b) => b.removeAttribute('aria-current'));
    tab.setAttribute('aria-current', 'page');
  }
  const opener = e.target.closest('[data-open]');
  if (opener) openSheet(opener.dataset.open);
  if (e.target.closest('[data-close]')) closeSheet(e.target.closest('.sheet'));
});
