'use strict';

(() => {
  const menuItems = [
    { label:'Inicio', href:'/' },
    { group:'Conócenos', items:[['Nuestra historia','/historia/'],['Hermandad','/#hermandad'],['Hermanas','/#hermanas']] },
    { group:'Cuaresma', items:[['Sábados de Romanos','/#cuaresma'],['Crónicas','/cronicas/'],['Nuestra Vieja Cuaresmera','/cuaresma/vieja-cuaresmera/']] },
    { label:'Vivencias', href:'/vivencias/' },
    { group:'Actualidad', items:[['Noticias','/noticias/']] },
    { label:'Zona hermana', href:'/zona/' }
  ];

  const select = selector => document.querySelector(selector);
  const root = select('#mn');
  const hamburger = select('#hb');

  const closeMenu = () => {
    if (root) root.innerHTML = '';
    if (hamburger) hamburger.setAttribute('aria-expanded', 'false');
  };

  const openMenu = () => {
    if (!root) return;
    root.innerHTML = `<div class="sc" data-menu-close></div>
      <aside class="mn" role="dialog" aria-modal="true" aria-label="Menú de navegación">
        <button class="x" type="button" data-menu-close aria-label="Cerrar menú">✕</button>
        ${menuItems.map(item => item.group
          ? `<div class="mn-group"><span>${item.group}</span>${item.items.map(([label,href]) => `<a href="${href}">${label}</a>`).join('')}</div>`
          : `<a class="mn-main" href="${item.href}">${item.label}</a>`).join('')}
      </aside>`;
    if (hamburger) hamburger.setAttribute('aria-expanded', 'true');
  };

  if (hamburger) {
    hamburger.setAttribute('aria-controls', 'mn');
    hamburger.setAttribute('aria-expanded', 'false');
    hamburger.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      if (root && root.querySelector('.mn')) closeMenu();
      else openMenu();
    });
  }

  if (root) root.addEventListener('click', event => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('[data-menu-close]') || target.closest('.mn a')) closeMenu();
  });

  document.querySelectorAll('.nav-trigger').forEach(button => button.addEventListener('click', event => {
    event.stopPropagation();
    const item = button.closest('.nav-drop');
    if (!item) return;
    const open = !item.classList.contains('open');
    document.querySelectorAll('.nav-drop.open').forEach(element => {
      element.classList.remove('open');
      element.querySelector('.nav-trigger')?.setAttribute('aria-expanded', 'false');
    });
    item.classList.toggle('open', open);
    button.setAttribute('aria-expanded', String(open));
  }));

  document.addEventListener('click', event => {
    const target = event.target;
    if (!(target instanceof Element) || target.closest('.nav-drop')) return;
    document.querySelectorAll('.nav-drop.open').forEach(element => {
      element.classList.remove('open');
      element.querySelector('.nav-trigger')?.setAttribute('aria-expanded', 'false');
    });
  });

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    document.querySelectorAll('.nav-drop.open').forEach(element => {
      element.classList.remove('open');
      element.querySelector('.nav-trigger')?.setAttribute('aria-expanded', 'false');
    });
    closeMenu();
  });
})();
