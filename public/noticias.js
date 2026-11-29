'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const meses = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const fecha = f => { const p=String(f || '').split('-'); return p.length===3 ? p[2].replace(/^0/,'')+' de '+meses[+p[1]-1]+' de '+p[0] : (f || ''); };
const resumen = t => { const s=String(t || '').replace(/\s+/g,' ').trim(); return s.length>185 ? s.slice(0,182).trimEnd()+'…' : s; };
const menuItems = [
  { label:'Inicio', href:'/' },
  { group:'Conócenos', items:[['Nuestra historia','/historia/'],['Hermandad','/#hermandad'],['Hermanas','/#hermanas']] },
  { group:'Cuaresma', items:[['Sábados de Romanos','/#cuaresma'],['Crónicas','/cronicas/']] },
  { group:'Actualidad', items:[['Noticias','/noticias/']] },
  { label:'Zona hermana', href:'/zona/' }
];
function menu(abrir) {
  $('#mn').innerHTML = abrir ? `<div class="sc" data-c="1"></div><div class="mn"><button class="x" data-c="1" aria-label="Cerrar">✕</button>${menuItems.map(x => x.group ? `<div class="mn-group"><span>${x.group}</span>${x.items.map(([label,href])=>`<a href="${href}">${label}</a>`).join('')}</div>` : `<a class="mn-main" href="${x.href}">${x.label}</a>`).join('')}</div>` : '';
}
$('#hb').addEventListener('click', () => menu(true));
document.addEventListener('click', e => { if (e.target.closest('[data-c]') || e.target.closest('.mn a')) menu(false); });
document.querySelectorAll('.nav-trigger').forEach(button => button.addEventListener('click', e => {
  e.stopPropagation();
  const item = button.closest('.nav-drop');
  const open = !item.classList.contains('open');
  document.querySelectorAll('.nav-drop.open').forEach(x => { x.classList.remove('open'); x.querySelector('.nav-trigger')?.setAttribute('aria-expanded','false'); });
  item.classList.toggle('open', open);
  button.setAttribute('aria-expanded', String(open));
}));
document.addEventListener('click', e => { if (!e.target.closest('.nav-drop')) document.querySelectorAll('.nav-drop.open').forEach(x => { x.classList.remove('open'); x.querySelector('.nav-trigger')?.setAttribute('aria-expanded','false'); }); });
document.addEventListener('keydown', e => { if(e.key==='Escape') document.querySelectorAll('.nav-drop.open').forEach(x => { x.classList.remove('open'); x.querySelector('.nav-trigger')?.setAttribute('aria-expanded','false'); }); });
fetch('/api/noticias').then(r=>{if(!r.ok)throw new Error('No se han podido cargar las noticias');return r.json();}).then(items=>{
 const root=$('#news-archive');
 if(!items.length){root.innerHTML='<p class="empty-news">Todavía no hay noticias publicadas. Pronto compartiremos aquí nuevas crónicas y recuerdos.</p>';return;}
 root.innerHTML=items.map(n=>'<a class="card news-card" href="/noticias/'+encodeURIComponent(n.slug || n.id)+'/"><div class="cover">'+(n.imagen?'<img src="/media/'+encodeURIComponent(n.imagen)+'" alt="'+esc(n.alt || 'Foto de la noticia «'+n.titulo+'» de Las Tribulaciones de Sara')+'" loading="lazy">':'Las Tribulaciones de Sara')+'</div><div class="body"><time datetime="'+esc(n.fecha)+'">'+esc(fecha(n.fecha))+'</time><h2>'+esc(n.titulo)+'</h2><p>'+esc(resumen(n.texto))+'</p><span class="read">Leer noticia completa →</span></div></a>').join('');
}).catch(()=>{if(!$('#news-archive a.news-card').length){$('#news-archive').innerHTML='<p class="empty-news">No se han podido cargar noticias en este momento. Vuelve a intentarlo más tarde.</p>';}});
