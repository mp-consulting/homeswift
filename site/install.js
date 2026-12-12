// The Install sections of the home and bridge pages: the tabs that pick where the bridge runs, and the Copy buttons
// on the code. Shared by index.html and bridge.html in every language; the labels follow <html lang>.
(() => {
  const labels = {
    en: { copy: 'Copy', copied: 'Copied', selected: 'Selected' },
    fr: { copy: 'Copier', copied: 'Copié', selected: 'Sélectionné' },
    es: { copy: 'Copiar', copied: 'Copiado', selected: 'Seleccionado' },
    pt: { copy: 'Copiar', copied: 'Copiado', selected: 'Selecionado' },
  };
  const L = labels[(document.documentElement.lang || 'en').split('-')[0]] || labels.en;

  // Tabs: one tablist per .seg, its panels the .term elements with the same data-pane in the same section. The
  // selection is a thumb that slides to the chosen tab (site.css, .seg.thumb); arrow keys move between tabs.
  for (const seg of document.querySelectorAll('.seg[role="tablist"]')) {
    const tabs = [...seg.querySelectorAll('[role="tab"]')];
    const panes = [...seg.closest('section').querySelectorAll('.term[data-pane]')];
    const moveThumb = () => {
      const on = seg.querySelector('[aria-selected="true"]');
      if (!on) return;
      seg.style.setProperty('--x', `${on.offsetLeft}px`); seg.style.setProperty('--w', `${on.offsetWidth}px`);
    };
    const select = (tab, focus) => {
      tabs.forEach((t) => { t.setAttribute('aria-selected', t === tab); t.tabIndex = t === tab ? 0 : -1; });
      panes.forEach((p) => { p.hidden = p.dataset.pane !== tab.dataset.pane; });
      moveThumb();
      if (focus) tab.focus();
    };
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => select(tab));
      tab.addEventListener('keydown', (e) => {
        const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        select(tabs[(to + tabs.length) % tabs.length], true);
      });
    });
    // The Mac tab is first; a visitor on Linux or Windows starts on Docker, which runs there.
    const platform = navigator.userAgentData?.platform || navigator.platform || '';
    const docker = tabs.find((t) => t.dataset.pane === 'docker');
    if (docker && /linux|win/i.test(platform) && !/android/i.test(navigator.userAgent)) select(docker);
    seg.classList.add('thumb'); moveThumb();
    requestAnimationFrame(() => seg.classList.add('ready'));
    addEventListener('resize', moveThumb);
    document.fonts?.ready.then(moveThumb);
  }

  // Copy: the code without its comments, so a JSON block stays valid JSON. The button keeps its icon; its words change.
  for (const button of document.querySelectorAll('.term .copy')) {
    const pre = button.parentElement.querySelector('pre');
    const words = [...button.childNodes].reverse().find((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
    const say = (text) => { if (words) words.textContent = text; };
    let timer;
    button.addEventListener('click', () => {
      const code = pre.cloneNode(true);
      code.querySelectorAll('.c').forEach((c) => c.remove());
      const text = code.textContent.split('\n').filter((line) => line.trim()).join('\n');
      const done = () => {
        say(L.copied); button.classList.add('done');
        clearTimeout(timer);
        timer = setTimeout(() => { say(L.copy); button.classList.remove('done'); }, 1400);
      };
      (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(done, () => {
        const range = document.createRange(); range.selectNodeContents(pre);
        const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); say(L.selected);
      });
    });
  }
})();
