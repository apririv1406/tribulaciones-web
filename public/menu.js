'use strict';
const menuItems = [
  { label:'Inicio', href:'/' },
  { group:'Conócenos', items:[['Nuestra historia','/historia/'],['Hermandad','/#hermandad'],['Hermanas','/#hermanas']] },
  { group:'Cuaresma', items:[['Sábados de Romanos','/#cuaresma'],['Crónicas','/cronicas/'],['Nuestra Vieja Cuaresmera','/cuaresma/vieja-cuaresmera/']] },
  { label:'Vivencias', href:'/vivencias/' },
  { group:'Actualidad', items:[['Noticias','/noticias/']] },
  { label:'Zona hermana', href:'/zona/' }
];
const $ = selector => document.querySelector(selector);
function menu(abrir) {
  const root = $('#mn');
  if (!root) return;
  root.innerHTML = abrir ? `<div class="sc" data-c="1"></div><div class="mn"><button class="x" data-c="1" aria-label="Cerrar">✕</button>${menuItems.map(x => x.group ? `<div class="mn-group"><span>${x.group}</span>${x.items.map(([label,href])=>`<a href="${href}">${label}</a>`).join('')}</div>` : `<a class="mn-main" href="${x.href}">${x.label}</a>`).join('')}</div>` : '';
}
const hamburger = $('#hb');
if (hamburger) hamburger.addEventListener('click', () => menu(true));
document.addEventListener('click', e => {
  if (e.target.closest('[data-c]') || e.target.closest('.mn a')) menu(false);
});
document.querySelectorAll('.nav-trigger').forEach(button => button.addEventListener('click', e => {
  e.stopPropagation();
  const item = button.closest('.nav-drop');
  const open = !item.classList.contains('open');
  document.querySelectorAll('.nav-drop.open').forEach(x => {
    x.classList.remove('open');
    x.querySelector('.nav-trigger')?.setAttribute('aria-expanded','false');
  });
  item.classList.toggle('open', open);
  button.setAttribute('aria-expanded', String(open));
}));
document.addEventListener('click', e => {
  if (!e.target.closest('.nav-drop')) document.querySelectorAll('.nav-drop.open').forEach(x => {
    x.classList.remove('open');
    x.querySelector('.nav-trigger')?.setAttribute('aria-expanded','false');
  });
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    document.querySelectorAll('.nav-drop.open').forEach(x => {
      x.classList.remove('open');
      x.querySelector('.nav-trigger')?.setAttribute('aria-expanded','false');
    });
    menu(false);
  }
});
