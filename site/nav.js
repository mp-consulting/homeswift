// The bar on every page: the language picker, and on narrow screens the menu that holds the links and the page's sections.
(() => {
  const picker = document.getElementById('lang');
  // Each option's value is this page in that language (the footer links to them too, without a script).
  picker?.addEventListener('change', () => {
    if (/^\/((fr|es|pt)\/)?([a-z]+\.html)?$/.test(picker.value)) location.href = picker.value;
  });

  const button = document.querySelector('.nav .menu'), panel = document.getElementById('nav-panel');
  if (!button || !panel) return;
  const setOpen = (open, focusButton) => {
    button.setAttribute('aria-expanded', String(open));
    panel.classList.toggle('open', open);
    if (!open && focusButton) button.focus();
  };
  button.addEventListener('click', () => {
    const open = button.getAttribute('aria-expanded') !== 'true';
    setOpen(open);
    if (open) panel.querySelector('a')?.focus();
  });
  panel.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel.classList.contains('open')) setOpen(false, true); });
  document.addEventListener('pointerdown', (e) => { if (panel.classList.contains('open') && !e.target.closest('.nav-bar')) setOpen(false); });
  // Wider than the menu's breakpoint, the links are in the bar: a menu left open closes.
  matchMedia('(min-width: 761px)').addEventListener('change', (e) => { if (e.matches) setOpen(false); });
})();
