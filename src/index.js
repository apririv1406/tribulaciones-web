import { ensureSchema } from './schema.js';
import { routeModulos, generarCuotasMensuales } from './modulos.js';

/* ---------- utilidades ---------- */
const te = new TextEncoder();
const b64 = buf => { let s = ''; new Uint8Array(buf).forEach(c => (s += String.fromCharCode(c))); return btoa(s); };
const b64u = buf => b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));
const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(s)))].map(x => x.toString(16).padStart(2, '0')).join('');
const same = (a, b) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };
const derive = async (pw, salt) => crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, await crypto.subtle.importKey('raw', te.encode(pw), 'PBKDF2', false, ['deriveBits']), 256);
const hashPw = async pw => { const salt = crypto.getRandomValues(new Uint8Array(16)); return 'p1$' + b64(salt) + '$' + b64(await derive(pw, salt)); };
const checkPw = async (pw, st) => { if (!st) return false; const [v, s, h] = st.split('$'); if (v !== 'p1') return false; return same(b64(await derive(pw, Uint8Array.from(atob(s), c => c.charCodeAt(0)))), h); };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const J = (d, status = 200, extra = {}) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra } });
const E = (msg, status = 400) => J({ error: msg }, status);
const getCookie = (req, n) => (req.headers.get('cookie') || '').split(/;\s*/).map(c => c.split('=')).find(c => c[0] === n)?.[1];
const setCookie = (req, n, v, maxAge, path = '/') => `${n}=${v}; HttpOnly; SameSite=Lax; Path=${path}; Max-Age=${maxAge}${new URL(req.url).protocol === 'https:' ? '; Secure' : ''}`;
const origin = (env, req) => (env.SITE_URL ? env.SITE_URL.replace(/\/$/, '') : new URL(req.url).origin);
const emailOk = e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && e.length <= 120;

// Acepta números internacionales. Si se introducen 9 cifras españolas,
// añade automáticamente el prefijo 34.
function normalizarTelefono(valor) {
  let n = String(valor || '').replace(/\D/g, '');
  if (n.startsWith('00')) n = n.slice(2);
  if (n.length === 9) n = '34' + n;
  return /^[1-9]\d{7,14}$/.test(n) ? n : null;
}

/* ---------- arranque ---------- */
function detalleError(e) {
  return { name: e?.name || 'Error', message: e?.message || String(e), stack: e?.stack || null,
    cause: e?.cause ? { name: e.cause.name || 'Error', message: e.cause.message || String(e.cause) } : null };
}
async function init(env, contexto = {}) {
  // No guardar esta promesa en una variable global del módulo: Cloudflare puede
  // reutilizar el isolate entre peticiones, pero cada petición tiene su propio
  // ciclo de vida. Una promesa creada en una petición no puede resolverse en otra.
  let etapa = 'comprobar_binding_DB';
  try {
    if (!env.DB) throw new Error('No existe el binding D1 env.DB en este entorno');
    etapa = 'ensureSchema';
    console.log('[INIT] Iniciando comprobación del esquema');
    await ensureSchema(env.DB);
    etapa = 'bootstrap';
    console.log('[INIT] Esquema comprobado; iniciando bootstrap');
    await bootstrap(env);
    console.log('[INIT] Inicialización completada');
  } catch (e) {
    console.error('[INIT_DIAGNOSTICO] ' + JSON.stringify({ etapa, contexto, error: detalleError(e), timestamp: new Date().toISOString() }));
    throw e;
  }
}
async function bootstrap(env) {
  const n = await env.DB.prepare('SELECT COUNT(*) n FROM hermanas').first();
  if (n.n === 0 && env.ADMIN_EMAIL) {
    const c = await env.DB.prepare("SELECT id FROM cargos WHERE nombre='Hermana'").first();
    await env.DB.prepare('INSERT INTO hermanas(nombre,email,cargo_id,es_admin) VALUES(?,?,?,1)').bind(env.ADMIN_NAME || 'Administradora', env.ADMIN_EMAIL.trim().toLowerCase(), c ? c.id : null).run();
  }
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil((async () => {
      await init(env, { method: 'SCHEDULED' });
      const fecha = new Date(controller.scheduledTime);
      const cuotas = await generarCuotasMensuales(env.DB, fecha);
      console.log('Cuotas programadas:', cuotas);
    })());
  },
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname;
    try {
      if (p === '/' && (req.method === 'GET' || req.method === 'HEAD')) {
        await init(env, { method: req.method, path: p, ray: req.headers.get('cf-ray') });
        return await paginaInicio(env, req);
      }
      if (p === '/sitemap.xml' && (req.method === 'GET' || req.method === 'HEAD')) {
        await init(env, { method: req.method, path: p, ray: req.headers.get('cf-ray') }); return await sitemapNoticias(env, url.origin);
      }
      if ((p === '/noticias' || p === '/cronicas') && (req.method === 'GET' || req.method === 'HEAD')) {
        return new Response(null, { status: 308, headers: { Location: url.origin + p + '/' } });
      }
      if ((p === '/noticias/' || p === '/cronicas/') && (req.method === 'GET' || req.method === 'HEAD')) {
        await init(env, { method: req.method, path: p, ray: req.headers.get('cf-ray') });
        return await paginaListado(env, req, p === '/cronicas/' ? 'cronica' : 'noticia');
      }
      const article = p.match(/^\/(noticias|cronicas)\/([^/]+)\/?$/);
      if (article && (req.method === 'GET' || req.method === 'HEAD')) {
        await init(env, { method: req.method, path: p, ray: req.headers.get('cf-ray') }); return await paginaContenido(env, decodeURIComponent(article[2]), url.origin, article[1] === 'cronicas' ? 'cronica' : 'noticia');
      }
      if (!p.startsWith('/api/') && !p.startsWith('/media/') && p !== '/viv-image') return env.ASSETS.fetch(req);
      await init(env, { method: req.method, path: p, ray: req.headers.get('cf-ray') }); return await route(req, env, url, p);
    } catch (e) {
      console.error('[FETCH_DIAGNOSTICO] ' + JSON.stringify({ method: req.method, path: p, ray: req.headers.get('cf-ray'), error: detalleError(e), timestamp: new Date().toISOString() }));
      return E('Error interno', 500);
    }
  },
};


/* ---------- imágenes históricas de Blogger ---------- */
async function vivImage(url) {
  const raw = url.searchParams.get('url');
  if (!raw) return new Response('Falta la imagen', { status: 400 });
  let source;
  try { source = new URL(raw); } catch { return new Response('URL no válida', { status: 400 }); }
  if (source.protocol !== 'https:' || source.hostname !== 'blogger.googleusercontent.com' || !source.pathname.startsWith('/img/')) {
    return new Response('Origen de imagen no permitido', { status: 403 });
  }
  const upstream = await fetch(source.toString(), {
    headers: { 'Referer': 'https://www.blogger.com/', 'User-Agent': 'Mozilla/5.0' },
    cf: { cacheTtl: 86400, cacheEverything: true }
  });
  if (!upstream.ok) return new Response('No se pudo obtener la fotografía', { status: upstream.status });
  const type = upstream.headers.get('content-type') || '';
  if (!type.startsWith('image/')) return new Response('El origen no devolvió una imagen', { status: 502 });
  const headers = new Headers({
    'Content-Type': type,
    'Cache-Control': 'public, max-age=86400, s-maxage=604800',
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*'
  });
  return new Response(upstream.body, { status: 200, headers });
}

/* ---------- enrutado ---------- */
async function route(req, env, url, p) {
  const m = req.method;
  if (m !== 'GET' && m !== 'HEAD' && req.headers.get('x-requested-with') !== 'fetch') return E('Petición no válida', 403);
  let r;
  if (m === 'GET' && p === '/viv-image') return vivImage(url);
  if (m === 'GET' && (r = p.match(/^\/media\/(\d+)$/))) return media(req, env, +r[1]);
  if (m === 'GET' && p === '/api/public') return publico(env);
  if (m === 'GET' && p === '/api/noticias') return noticiasPublicas(env, 'noticia');
  if (m === 'GET' && p === '/api/cronicas') return noticiasPublicas(env, 'cronica');
  if (m === 'GET' && p === '/api/auth/google') return gStart(req, env);
  if (m === 'GET' && p === '/api/auth/google/callback') return gCallback(req, env, url);
  const b = m === 'POST' || m === 'PUT' ? await req.json().catch(() => ({})) : {};
  if (m === 'POST' && p === '/api/auth/login') return login(req, env, b);
  if (m === 'POST' && p === '/api/auth/forgot') return E('Ponte en contacto con la administradora por WhatsApp para restablecer tu contraseña.', 410);
  if (m === 'POST' && p === '/api/auth/password/set') return passSet(req, env, b);
  if (m === 'POST' && p === '/api/setup') return setup(req, env, b);
  const me = await userOf(req, env);
  if (m === 'GET' && p === '/api/me') return me ? J(me) : E('No has iniciado sesión', 401);
  if (!me) return E('No has iniciado sesión', 401);
  if (m === 'POST' && p === '/api/perfil') return perfilGuardar(env, me, b);
  if (p.startsWith('/api/modulos/')) return routeModulos(req, env, me, m, p, b);
  if (m === 'POST' && p === '/api/auth/logout') {
    await env.DB.prepare('DELETE FROM sesiones WHERE id=?').bind(await sha(getCookie(req, 'sid'))).run();
    return J({ ok: true }, 200, { 'Set-Cookie': setCookie(req, 'sid', '', 0) });
  }
  if (m === 'POST' && p === '/api/auth/password/change') return passChange(env, me, b);
  if (!p.startsWith('/api/admin/')) return E('No encontrado', 404);
  if (!me.admin) return E('No tienes permiso para esto', 403);
  return admin(req, env, me, m, p, b);
}

/* ---------- sesiones y límites ---------- */
async function userOf(req, env) {
  const sid = getCookie(req, 'sid');
  if (!sid) return null;
  const r = await env.DB.prepare(`SELECT h.id,h.nombre,h.email,h.telefono,h.foto_id,h.estado,h.es_admin,c.nombre cargo,COALESCE(c.permiso,'none') permiso,
    COALESCE((SELECT a.alergias FROM lts_perfil_alergias a WHERE a.hermana_id=h.id),(SELECT a.alergias FROM alergias_hermanas a WHERE a.hermana_id=h.id),'') alergias,
    COALESCE((SELECT a.observaciones FROM lts_perfil_alergias a WHERE a.hermana_id=h.id),(SELECT a.observaciones FROM alergias_hermanas a WHERE a.hermana_id=h.id),'') alergias_observaciones
    FROM sesiones s JOIN hermanas h ON h.id=s.hermana_id LEFT JOIN cargos c ON c.id=h.cargo_id WHERE s.id=? AND s.expira>? AND h.estado!='Baja'`).bind(await sha(sid), Date.now()).first();
  if (!r) return null;
  return { id: r.id, nombre: r.nombre, email: r.email, telefono: r.telefono || '', foto_id: r.foto_id || null, alergias: r.alergias || '', alergias_observaciones: r.alergias_observaciones || '', estado: r.estado, cargo: r.cargo, cargo_permiso: r.permiso, admin: !!r.es_admin, tes: !!(r.es_admin || r.permiso === 'tes'), actas: !!(r.es_admin || r.permiso === 'actas') };
}
async function session(req, env, hid, body = { ok: true }, redirect) {
  const raw = rand(32);
  const ahora = Date.now();
  // La creación de la sesión y la actualización del último acceso deben ser
  // una única operación: si una escritura falla, no dejamos el inicio de
  // sesión a medias. D1 ejecuta batch dentro de una transacción.
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sesiones WHERE expira<?').bind(ahora),
    env.DB.prepare('INSERT INTO sesiones(id,hermana_id,expira) VALUES(?,?,?)').bind(await sha(raw), hid, ahora + 30 * 864e5),
    env.DB.prepare("UPDATE hermanas SET ultimo_acceso=datetime('now') WHERE id=?").bind(hid)
  ]);
  const c = setCookie(req, 'sid', raw, 30 * 86400);
  if (redirect) return new Response(null, { status: 302, headers: { Location: redirect, 'Set-Cookie': c, 'Cache-Control': 'no-store' } });
  return J(body, 200, { 'Set-Cookie': c });
}
async function limited(env, clave, max, ventana) {
  const r = await env.DB.prepare('SELECT COUNT(*) n FROM intentos WHERE clave=? AND ts>?').bind(clave, Date.now() - ventana).first();
  return r.n >= max;
}
async function fail(env, clave) {
  await env.DB.prepare('INSERT INTO intentos VALUES(?,?)').bind(clave, Date.now()).run();
  await env.DB.prepare('DELETE FROM intentos WHERE ts<?').bind(Date.now() - 864e5).run();
}
const ipOf = req => req.headers.get('cf-connecting-ip') || '-';
const pwOk = pw => pw.length >= 8 && pw.length <= 128;

/* ---------- acceso ---------- */
async function login(req, env, b) {
  const email = String(b.email || '').trim().toLowerCase(), pw = String(b.password || ''), ip = ipOf(req);
  if ((await limited(env, 'l:' + email, 8, 9e5)) || (await limited(env, 'i:' + ip, 30, 9e5))) return E('Demasiados intentos. Espera unos minutos.', 429);
  const h = await env.DB.prepare('SELECT id,pass_hash,estado FROM hermanas WHERE email=?').bind(email).first();
  const ok = h ? await checkPw(pw, h.pass_hash) : (await derive(pw, new Uint8Array(16)), false);
  if (!ok || h.estado === 'Baja') { await fail(env, 'l:' + email); await fail(env, 'i:' + ip); return E('Correo o contraseña incorrectos', 401); }
  return session(req, env, h.id);
}
async function passSet(req, env, b) {
  const pw = String(b.password || '');
  if (!pwOk(pw)) return E('La contraseña debe tener entre 8 y 128 caracteres');
  const t = await env.DB.prepare('SELECT hermana_id FROM tokens WHERE id=? AND expira>?').bind(await sha(String(b.token || '')), Date.now()).first();
  if (!t) return E('El enlace ha caducado o ya se usó. Pide uno nuevo.', 410);
  const h = await env.DB.prepare("SELECT id FROM hermanas WHERE id=? AND estado!='Baja'").bind(t.hermana_id).first();
  if (!h) return E('Cuenta no disponible', 403);
  await env.DB.batch([
    env.DB.prepare('UPDATE hermanas SET pass_hash=? WHERE id=?').bind(await hashPw(pw), h.id),
    env.DB.prepare('DELETE FROM tokens WHERE hermana_id=?').bind(h.id),
    env.DB.prepare('DELETE FROM sesiones WHERE hermana_id=?').bind(h.id),
  ]);
  return session(req, env, h.id);
}
async function passChange(env, me, b) {
  const act = String(b.actual || ''), nue = String(b.nueva || '');
  if (!pwOk(nue)) return E('La contraseña nueva debe tener entre 8 y 128 caracteres');
  const h = await env.DB.prepare('SELECT pass_hash FROM hermanas WHERE id=?').bind(me.id).first();
  if (h.pass_hash && !(await checkPw(act, h.pass_hash))) return E('La contraseña actual no es correcta', 403);
  await env.DB.prepare('UPDATE hermanas SET pass_hash=? WHERE id=?').bind(await hashPw(nue), me.id).run();
  return J({ ok: true });
}
async function perfilGuardar(env, me, b) {
  const cur = await env.DB.prepare('SELECT nombre,telefono,foto_id FROM hermanas WHERE id=?').bind(me.id).first();
  if (!cur) return E('No se ha encontrado tu ficha',404);
  const nombre = String(b.nombre ?? cur.nombre).trim();
  const telefonoTexto = String(b.telefono ?? cur.telefono ?? '').trim();
  const telefono = telefonoTexto ? normalizarTelefono(telefonoTexto) : null;
  if (nombre.length < 2 || nombre.length > 80) return E('Escribe tu nombre y apellidos');
  if (telefonoTexto && !telefono) return E('El teléfono no es válido. Utiliza el prefijo internacional, por ejemplo +34 600 000 000.');
  let foto = cur.foto_id;
  let nueva = null;
  if (b.foto) {
    nueva = await guardarImagen(env,b.foto);
    if (!nueva) return E('La fotografía no es válida o pesa demasiado');
  }
  if (nueva) { await borrarImagen(env,foto); foto=nueva; }
  else if (b.quitar_foto) { await borrarImagen(env,foto); foto=null; }
  const alergias = String(b.alergias || '').slice(0,1000);
  const alergiasObservaciones = String(b.alergias_observaciones || '').trim().slice(0,1000) || null;
  await env.DB.batch([
    env.DB.prepare('UPDATE hermanas SET nombre=?,telefono=?,foto_id=? WHERE id=?').bind(nombre,telefono,foto,me.id),
    env.DB.prepare(`INSERT INTO alergias_hermanas(hermana_id,alergias,observaciones,actualizado) VALUES(?,?,?,datetime('now'))
      ON CONFLICT(hermana_id) DO UPDATE SET alergias=excluded.alergias,observaciones=excluded.observaciones,actualizado=datetime('now')`).bind(me.id,alergias,alergiasObservaciones),
    env.DB.prepare(`INSERT INTO lts_perfil_alergias(hermana_id,alergias,observaciones,actualizado) VALUES(?,?,?,datetime('now'))
      ON CONFLICT(hermana_id) DO UPDATE SET alergias=excluded.alergias,observaciones=excluded.observaciones,actualizado=datetime('now')`).bind(me.id,alergias,alergiasObservaciones)
  ]);
  return J({ok:true});
}
async function setup(req, env, b) {
  if (!env.SETUP_KEY) return E('No disponible', 403);
  const ip = ipOf(req);
  if (await limited(env, 's:' + ip, 5, 36e5)) return E('Demasiados intentos', 429);
  await fail(env, 's:' + ip);
  if (!same(String(b.key || ''), env.SETUP_KEY)) return E('Clave incorrecta', 403);
  const pw = String(b.password || '');
  if (!pwOk(pw)) return E('La contraseña debe tener entre 8 y 128 caracteres');
  const a = await env.DB.prepare('SELECT id FROM hermanas WHERE es_admin=1 AND pass_hash IS NULL ORDER BY id LIMIT 1').first();
  if (!a) return E('La administradora ya tiene contraseña. Usa "He olvidado mi contraseña".', 409);
  await env.DB.prepare('UPDATE hermanas SET pass_hash=? WHERE id=?').bind(await hashPw(pw), a.id).run();
  return session(req, env, a.id);
}

/* ---------- Google ---------- */
async function gStart(req, env) {
  const o = origin(env, req);
  if (!env.GOOGLE_CLIENT_ID) return new Response(null, { status: 302, headers: { Location: o + '/zona/#/error/google' } });
  const st = rand(16);
  const u = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: o + '/api/auth/google/callback', response_type: 'code', scope: 'openid email', state: st, prompt: 'select_account' });
  return new Response(null, { status: 302, headers: { Location: u, 'Set-Cookie': setCookie(req, 'gst', st, 600, '/api/auth'), 'Cache-Control': 'no-store' } });
}
async function gCallback(req, env, url) {
  const o = origin(env, req);
  const back = e => new Response(null, { status: 302, headers: { Location: `${o}/zona/#/error/${e}`, 'Set-Cookie': setCookie(req, 'gst', '', 0, '/api/auth') } });
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return back('google');
  const st = url.searchParams.get('state'), code = url.searchParams.get('code');
  if (!code || !st || st !== getCookie(req, 'gst')) return back('google');
  const tr = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: o + '/api/auth/google/callback', grant_type: 'authorization_code' }) });
  if (!tr.ok) return back('google');
  const { id_token } = await tr.json();
  const ir = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(id_token));
  if (!ir.ok) return back('google');
  const info = await ir.json();
  if (info.aud !== env.GOOGLE_CLIENT_ID || String(info.email_verified) !== 'true' || !info.email) return back('google');
  const h = await env.DB.prepare("SELECT id FROM hermanas WHERE email=? AND estado!='Baja'").bind(info.email.toLowerCase()).first();
  if (!h) return back('no-registrada');
  return session(req, env, h.id, null, o + '/zona/#/');
}

/* ---------- imágenes ---------- */
async function guardarImagen(env, dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m || m[2].length > 1000000) return null;
  const r = await env.DB.prepare('INSERT INTO imagenes(tipo,datos) VALUES(?,?)').bind(m[1], m[2]).run();
  return r.meta.last_row_id;
}
async function borrarImagen(env, id) { if (id) await env.DB.prepare('DELETE FROM imagenes WHERE id=?').bind(id).run(); }
async function media(req, env, id) {
  const me = await userOf(req, env);
  const r = await env.DB.prepare('SELECT i.tipo,i.datos FROM imagenes i WHERE i.id=?1 AND (?2=1 OR EXISTS(SELECT 1 FROM noticias WHERE imagen_id=i.id) OR EXISTS(SELECT 1 FROM hermanas WHERE foto_id=i.id AND visible_web=1 AND estado!=\'Baja\') OR EXISTS(SELECT 1 FROM hermanas WHERE foto_id=i.id AND id=?3))').bind(id, me && me.admin ? 1 : 0, me?.id || 0).first();
  if (!r) return new Response('No encontrada', { status: 404 });
  return new Response(Uint8Array.from(atob(r.datos), c => c.charCodeAt(0)), { headers: { 'Content-Type': r.tipo, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' } });
}

/* ---------- parte pública ---------- */
async function publico(env) {
  const [h, n, t] = await Promise.all([
    env.DB.prepare("SELECT h.nombre,c.nombre cargo,h.anio_entrada anio,h.foto_id foto FROM hermanas h LEFT JOIN cargos c ON c.id=h.cargo_id WHERE h.visible_web=1 AND h.estado!='Baja' ORDER BY CASE WHEN lower(COALESCE(c.nombre,''))='hermana' THEN 1 ELSE 0 END,COALESCE(c.orden,99),CASE WHEN h.anio_entrada IS NULL THEN 1 ELSE 0 END,h.anio_entrada,h.nombre").all(),
    env.DB.prepare("SELECT id,titulo,texto,fecha,imagen_id imagen,url,tipo,slug,alt FROM noticias ORDER BY fecha DESC,id DESC LIMIT 12").all(),
    env.DB.prepare('SELECT anio,texto FROM hitos ORDER BY orden,id').all(),
  ]);
  return J({ hermanas: h.results, noticias: n.results, hitos: t.results }, 200, { 'Cache-Control': 'no-store' });
}

async function noticiasPublicas(env, tipo) {
  const r = await env.DB.prepare('SELECT id,titulo,texto,fecha,imagen_id imagen,url,tipo,slug,alt FROM noticias WHERE tipo=? ORDER BY fecha DESC,id DESC').bind(tipo).all();
  return J(r.results, 200, { 'Cache-Control': 'no-store' });
}
const htmlEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
function fechaPublicacion(valor) {
  const partes = String(valor || '').split('-');
  const meses = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  if (partes.length !== 3 || !/^\d{4}$/.test(partes[0]) || !/^\d{2}$/.test(partes[1]) || !/^\d{2}$/.test(partes[2])) return String(valor || '');
  const mes = Number(partes[1]);
  return mes >= 1 && mes <= 12 ? Number(partes[2]) + ' de ' + meses[mes - 1] + ' de ' + partes[0] : String(valor || '');
}
function tarjetaPublicacion(n, raiz) {
  const id = Number(n.id);
  if (!Number.isSafeInteger(id) || id < 1) return '';
  const titulo = htmlEsc(n.titulo);
  const texto = String(n.texto || '').replace(/\s+/g, ' ').trim();
  const resumen = htmlEsc(texto.length > 185 ? texto.slice(0, 182).trimEnd() + '…' : texto);
  const fecha = htmlEsc(fechaPublicacion(n.fecha));
  const alt = htmlEsc(n.alt || 'Foto de la publicación «' + String(n.titulo || '').trim() + '» de Las Tribulaciones de Sara');
  const imagen = n.imagen ? '<img src="/media/' + Number(n.imagen) + '" alt="' + alt + '" loading="lazy">' : 'Las Tribulaciones de Sara';
  const etiqueta = raiz === 'cronicas' ? 'Leer crónica completa' : 'Leer noticia completa';
  return '<a class="card news-card" href="/' + raiz + '/' + encodeURIComponent(n.slug || id) + '/"><div class="cover">' + imagen + '</div><div class="body"><time datetime="' + htmlEsc(n.fecha) + '">' + fecha + '</time><h2>' + titulo + '</h2><p>' + resumen + '</p><span class="read">' + etiqueta + ' →</span></div></a>';
}
async function paginaListado(env, req, tipo) {
  const raiz = tipo === 'cronica' ? 'cronicas' : 'noticias';
  const assetReq = new Request(req.url, { method: 'GET' });
  const asset = await env.ASSETS.fetch(assetReq);
  if (!asset.ok) return req.method === 'HEAD' ? new Response(null, { status: asset.status, headers: asset.headers }) : asset;
  const plantilla = await asset.text();
  const marcador = /<section id="news-archive" class="news-archive" aria-live="polite">[\s\S]*?<\/section>/;
  if (!marcador.test(plantilla)) return new Response('No se ha encontrado la plantilla de publicaciones', { status: 500, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const r = await env.DB.prepare('SELECT id,titulo,texto,fecha,imagen_id imagen,slug,alt FROM noticias WHERE tipo=? ORDER BY fecha DESC,id DESC').bind(tipo).all();
  const tarjetas = r.results.map(n => tarjetaPublicacion(n, raiz)).filter(Boolean).join('');
  const vacio = tipo === 'cronica' ? 'Todavía no hay crónicas publicadas. Pronto compartiremos aquí nuevas crónicas y recuerdos.' : 'Todavía no hay noticias publicadas. Pronto compartiremos aquí nuevas noticias y recuerdos.';
  const contenido = tarjetas || '<p class="empty-news">' + vacio + '</p>';
  const html = plantilla.replace(marcador, '<section id="news-archive" class="news-archive" aria-live="polite">' + contenido + '</section>');
  const headers = new Headers(asset.headers);
  headers.delete('Content-Length');
  headers.delete('Content-Encoding');
  headers.delete('Content-MD5');
  headers.delete('ETag');
  headers.delete('Accept-Ranges');
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'public, max-age=120');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(req.method === 'HEAD' ? null : html, { status: asset.status, statusText: asset.statusText, headers });
}

function slugPublicacion(titulo, id) {
  let slug = String(titulo || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/-+/g, '-');
  if (!slug) slug = 'publicacion';
  if (slug.length > 60) {
    const corte = slug.slice(0, 60), guion = corte.lastIndexOf('-');
    slug = (guion > 0 ? corte.slice(0, guion) : corte).replace(/-+$/g, '') || 'publicacion-' + id;
  }
  return slug;
}
async function slugUnico(db, tipo, titulo, id) {
  const base = slugPublicacion(titulo, id);
  let slug = base, intento = 0, colision = await db.prepare('SELECT id FROM noticias WHERE tipo=? AND slug=? AND id!=?').bind(tipo, slug, id).first();
  while (colision) {
    const sufijo = '-' + id + (intento ? '-' + intento : '');
    slug = base.slice(0, 60 - sufijo.length).replace(/-+$/g, '') + sufijo;
    intento++;
    colision = await db.prepare('SELECT id FROM noticias WHERE tipo=? AND slug=? AND id!=?').bind(tipo, slug, id).first();
  }
  return slug;
}
function recortarDescripcion(texto, max = 155) {
  const limpio = String(texto || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (limpio.length <= max) return limpio;
  const corte = limpio.slice(0, max + 1), espacio = corte.lastIndexOf(' ');
  return (espacio > Math.floor(max * 0.65) ? corte.slice(0, espacio) : limpio.slice(0, max)).trim();
}
async function paginaInicio(env, req) {
  const asset = await env.ASSETS.fetch(new Request(req.url, { method: 'GET' }));
  if (!asset.ok) return req.method === 'HEAD' ? new Response(null, { status: asset.status, headers: asset.headers }) : asset;
  const plantilla = await asset.text();
  const [hermanas, cronicas, noticias] = await Promise.all([
    env.DB.prepare("SELECT h.nombre,c.nombre cargo,h.anio_entrada anio,h.foto_id foto FROM hermanas h LEFT JOIN cargos c ON c.id=h.cargo_id WHERE h.visible_web=1 AND h.estado!='Baja' ORDER BY CASE WHEN lower(COALESCE(c.nombre,''))='hermana' THEN 1 ELSE 0 END,COALESCE(c.orden,99),CASE WHEN h.anio_entrada IS NULL THEN 1 ELSE 0 END,h.anio_entrada,h.nombre").all(),
    env.DB.prepare("SELECT id,titulo,texto,fecha,imagen_id imagen,url,tipo,slug,alt FROM noticias WHERE tipo='cronica' ORDER BY fecha DESC,id DESC LIMIT 3").all(),
    env.DB.prepare("SELECT id,titulo,texto,fecha,imagen_id imagen,url,tipo,slug,alt FROM noticias WHERE tipo='noticia' ORDER BY fecha DESC,id DESC LIMIT 3").all()
  ]);
  const render = (n, raiz, etiqueta) => {
    const titulo=htmlEsc(n.titulo), href='/'+raiz+'/'+encodeURIComponent(n.slug||n.id)+'/', resumen=htmlEsc(recortarDescripcion(n.texto,165));
    const alt=htmlEsc(n.alt||'Foto de la publicación «'+String(n.titulo||'').trim()+'» de Las Tribulaciones de Sara');
    const imagen=n.imagen?'<img src="/media/'+Number(n.imagen)+'" alt="'+alt+'" loading="lazy">':'<span class="home-news-placeholder">'+etiqueta+'</span>';
    return '<article class="home-news-card"><a class="home-news-photo" href="'+href+'" aria-label="Leer '+titulo+'">'+imagen+'</a><div class="home-news-body"><small class="home-news-meta">'+etiqueta.toUpperCase()+' · '+htmlEsc(fechaPublicacion(n.fecha))+'</small><h3>'+titulo+'</h3><p>'+resumen+'</p><div class="home-news-actions"><a class="home-news-read" href="'+href+'">Leer '+etiqueta.toLowerCase()+'</a></div></div></article>';
  };
  const hermanasHtml=hermanas.results.length?hermanas.results.map(h=>'<div class="card" style="text-align:center;padding:22px 14px"><div class="av">'+(h.foto?'<img src="/media/'+Number(h.foto)+'" alt="Fotografía de '+htmlEsc(h.nombre)+'" loading="lazy">':htmlEsc(String(h.nombre).split(/\s+/).map(x=>x[0]).slice(0,2).join('')) )+'</div><b>'+htmlEsc(h.nombre)+'</b><br><span class="mu">'+htmlEsc(h.cargo||'Hermana')+'</span>'+(h.anio?'<br><small class="mu">'+(Number(h.anio)===2007?'Fundadora':'En el cuartel desde '+htmlEsc(h.anio))+'</small>':'')+'</div>').join(''):'<p class="mu">Estamos preparando este espacio. Las hermanas que tengan activada la opción «Aparece en la web» se mostrarán aquí.</p>';
  const cr=cronicas.results.length?cronicas.results.map(n=>render(n,'cronicas','Crónica')).join(''):'<p class="mu">Pronto compartiremos aquí las crónicas de nuestra Cuaresma.</p>';
  const no=noticias.results.length?noticias.results.map(n=>render(n,'noticias','Noticia')).join(''):'<p class="mu">Pronto publicaremos aquí las noticias del cuartel.</p>';
  let html=plantilla.replace('<div class="hg" id="hermanas-l"></div>','<div class="hg" id="hermanas-l">'+hermanasHtml+'</div>');
  html=html.replace('<div class="ng" id="cronicas-home" aria-live="polite"><p class="mu">Cargando nuestras crónicas…</p></div>','<div class="ng" id="cronicas-home" aria-live="polite">'+cr+'</div>');
  html=html.replace('<div class="ng" id="noticias-l"></div>','<div class="ng" id="noticias-l">'+no+'</div>');
  const headers=new Headers(asset.headers);
  for(const h of ['Content-Length','Content-Encoding','Content-MD5','ETag','Accept-Ranges'])headers.delete(h);
  headers.set('Content-Type','text/html; charset=utf-8');headers.set('Cache-Control','public, max-age=300');headers.set('X-Content-Type-Options','nosniff');
  return new Response(req.method==='HEAD'?null:html,{status:asset.status,headers});
}

async function paginaContenido(env, identificador, base, tipo) {
  const esId = /^\d+$/.test(String(identificador));
  const n = esId
    ? await env.DB.prepare('SELECT id,titulo,texto,fecha,imagen_id imagen,url,tipo,slug,alt FROM noticias WHERE id=? AND tipo=?').bind(Number(identificador),tipo).first()
    : await env.DB.prepare('SELECT id,titulo,texto,fecha,imagen_id imagen,url,tipo,slug,alt FROM noticias WHERE slug=? AND tipo=?').bind(String(identificador),tipo).first();
  const raiz = tipo === 'cronica' ? 'cronicas' : 'noticias', etiqueta = tipo === 'cronica' ? 'Crónica de Cuaresma' : 'Noticias del cuartel';
  if (!n) return new Response('<!doctype html><html lang="es"><meta charset="utf-8"><title>Contenido no encontrado</title><h1>Contenido no encontrado</h1><a href="/' + raiz + '/">Volver</a></html>', { status:404, headers:{'Content-Type':'text/html; charset=utf-8'} });
  const slug = n.slug || slugPublicacion(n.titulo, n.id);
  const canonical = base + '/' + raiz + '/' + encodeURIComponent(slug) + '/';
  if (esId) return new Response(null, { status: 301, headers: { Location: canonical, 'Cache-Control': 'public, max-age=86400' } });
  const title = htmlEsc(n.titulo), desc = htmlEsc(recortarDescripcion(n.texto, 155));
  const img = n.imagen ? base + '/media/' + n.imagen : base + '/logo.png';
  const date = htmlEsc(n.fecha || '');
  const original = n.url ? '<p><a class="btn" href="' + htmlEsc(n.url) + '" target="_blank" rel="noopener noreferrer">Ver publicación original ↗</a></p>' : '';
  const alt = htmlEsc(n.alt || 'Foto de ' + (tipo === 'cronica' ? 'la crónica' : 'la noticia') + ' «' + String(n.titulo || '').trim() + '» de Las Tribulaciones de Sara');
  const imagenArticulo = n.imagen ? '<img class="cover" src="/media/' + n.imagen + '" alt="' + alt + '">' : '';
  const body = '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + title + ' | Las Tribulaciones de Sara</title><meta name="description" content="' + desc + '"><link rel="canonical" href="' + canonical + '"><meta name="robots" content="index,follow"><meta property="og:type" content="article"><meta property="og:site_name" content="Las Tribulaciones de Sara"><meta property="og:title" content="' + title + '"><meta property="og:description" content="' + desc + '"><meta property="og:url" content="' + canonical + '"><meta property="og:image" content="' + img + '"><meta name="twitter:card" content="summary_large_image"><script type="application/ld+json">' + JSON.stringify({ '@context':'https://schema.org','@type':'NewsArticle','headline':n.titulo,'datePublished':n.fecha,'image':[img],'mainEntityOfPage':canonical,'publisher':{'@type':'Organization','name':'Las Tribulaciones de Sara','logo':{'@type':'ImageObject','url':base+'/logo.png'}} }).replace(/</g,'\\u003c') + '</script><link rel="icon" href="/logo.png"><link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600;700&family=Inter:wght@400;500;600&display=swap" rel="stylesheet"><link rel="stylesheet" href="/estilos.css?v=20261112-13"><style>.article-wrap{max-width:900px;margin:0 auto;padding:48px 22px 80px}.article-wrap .cover{width:100%;max-height:560px;object-fit:cover;border-radius:20px;margin:24px 0}.article-wrap .copy{font-size:17px;line-height:1.85;white-space:pre-line}.article-wrap h1{font:700 clamp(36px,6vw,58px)/1.05 "Cormorant Garamond",Georgia,serif;color:var(--dk)}.back{display:inline-block;margin-bottom:26px;color:var(--br)}</style></head><body><header><nav id="nav"><a class="logo" href="/"><img src="/logo.png" alt="Escudo de Las Tribulaciones de Sara"></a><a class="dk" href="/">Inicio</a><div class="nav-drop"><button class="dk nav-trigger" type="button" aria-haspopup="true" aria-expanded="false">Historia <span>⌄</span></button><div class="nav-menu"><a href="/historia/">Nuestra historia</a><a href="/#hermandad">Hermandad</a></div></div><a class="dk" href="/#cuaresma">Cuaresma</a><div class="nav-drop"><button class="dk nav-trigger" type="button" aria-haspopup="true" aria-expanded="false">Publicaciones <span>⌄</span></button><div class="nav-menu"><a href="/noticias/">Noticias</a><a href="/cronicas/">Crónicas</a></div></div><a class="cta" href="/zona/">Zona hermana</a><button class="hb" id="hb" aria-label="Abrir menú"><i></i><i></i><i></i></button></nav></header><div id="mn"></div><main class="article-wrap"><a class="back" href="/' + raiz + '/">← Volver a ' + (tipo === 'cronica' ? 'las crónicas' : 'las noticias') + '</a><div class="tag">' + etiqueta + ' · Las Tribulaciones de Sara</div><small class="mu">' + date + '</small><h1>' + title + '</h1>' + imagenArticulo + '<div class="copy">' + htmlEsc(n.texto) + '</div>' + original + '</main><footer class="dkb ft"><div class="in"><div style="display:flex;align-items:center;gap:16px"><img src="/logo.png" alt="Escudo de Las Tribulaciones de Sara"><div><b style="font:700 24px Cormorant Garamond,Georgia,serif;color:#e8c23a">Las Tribulaciones de Sara</b><br><span style="opacity:.75;font-size:14px">Puente Genil · Desde 2007</span></div></div><div style="display:flex;flex-direction:column;gap:10px"><a href="https://www.google.com/maps/search/?api=1&query=Calle+San+Sebasti%C3%A1n%2C+27%2C+14500+Puente+Genil%2C+C%C3%B3rdoba" target="_blank" rel="noopener" style="color:#f2ead6;text-decoration:none">Calle San Sebastián, 27<br>14500 Puente Genil, Córdoba<span style="color:#e8c23a"> · Cómo llegar</span></a><a href="https://www.instagram.com/tribulacionesdesara/" target="_blank" rel="noopener" style="color:#e8c23a;text-decoration:none;font-weight:600">Instagram · @tribulacionesdesara</a><a href="https://lastribulacionesdesara.blogspot.com/" target="_blank" rel="noopener" style="color:#f2ead6;text-decoration:none;font-weight:600">Archivo histórico · Blog</a></div></div></footer><script>const menuItems=[{label:"Inicio",href:"/"},{group:"Historia",items:[["Nuestra historia","/historia/"],["Hermandad","/#hermandad"]]},{label:"Cuaresma",href:"/#cuaresma"},{group:"Publicaciones",items:[["Noticias","/noticias/"],["Crónicas","/cronicas/"]]},{label:"Zona hermana",href:"/zona/"}];const menu=open=>{document.querySelector("#mn").innerHTML=open?"<div class=\\\"sc\\\" data-c=\\\"1\\\"></div><div class=\\\"mn\\\"><button class=\\\"x\\\" data-c=\\\"1\\\" aria-label=\\\"Cerrar\\\">✕</button>"+menuItems.map(x=>x.group?"<div class=\\\"mn-group\\\"><span>"+x.group+"</span>"+x.items.map(y=>"<a href=\\\""+y[1]+"\\\">"+y[0]+"</a>").join("")+"</div>":"<a class=\\\"mn-main\\\" href=\\\""+x.href+"\\\">"+x.label+"</a>").join("")+"</div>":""};document.querySelector("#hb").addEventListener("click",()=>menu(true));document.addEventListener("click",e=>{if(e.target.closest("[data-c]")||e.target.closest(".mn a"))menu(false)});document.querySelectorAll(".nav-trigger").forEach(button=>button.addEventListener("click",e=>{e.stopPropagation();const item=button.closest(".nav-drop"),open=!item.classList.contains("open");document.querySelectorAll(".nav-drop.open").forEach(x=>{x.classList.remove("open");x.querySelector(".nav-trigger")?.setAttribute("aria-expanded","false")});item.classList.toggle("open",open);button.setAttribute("aria-expanded",String(open))}));document.addEventListener("click",e=>{if(!e.target.closest(".nav-drop"))document.querySelectorAll(".nav-drop.open").forEach(x=>{x.classList.remove("open");x.querySelector(".nav-trigger")?.setAttribute("aria-expanded","false")})});document.addEventListener("keydown",e=>{if(e.key==="Escape")document.querySelectorAll(".nav-drop.open").forEach(x=>{x.classList.remove("open");x.querySelector(".nav-trigger")?.setAttribute("aria-expanded","false")})});</script></body></html>';
  return new Response(body, { headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'public, max-age=120','X-Content-Type-Options':'nosniff'} });
}
async function sitemapNoticias(env, base) {
  const r = await env.DB.prepare('SELECT slug,tipo FROM noticias ORDER BY fecha DESC,id DESC').all();
  const urls = [base+'/',base+'/historia/',base+'/noticias/',base+'/cronicas/',...r.results.map(n=>base+'/'+(n.tipo === 'cronica' ? 'cronicas' : 'noticias')+'/'+encodeURIComponent(n.slug)+'/')];
  const xml = '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls.map(u=>'<url><loc>'+u.replace(/&/g,'&amp;')+'</loc></url>').join('') + '</urlset>';
  return new Response(xml,{headers:{'Content-Type':'application/xml; charset=utf-8','Cache-Control':'public, max-age=300'}});
}

/* ---------- administración ---------- */
const cuentaDe = r => (r.tiene_pass || r.ultimo_acceso ? 'activa' : r.invitada ? 'invitada' : 'sin');
async function admin(req, env, me, m, p, b) {
  let r;
  if (m === 'POST' && p === '/api/admin/hermanas/publicar-activas') {
    await env.DB.prepare("UPDATE hermanas SET visible_web=1 WHERE estado='Activa'").run();
    return J({ ok: true });
  }
  if (m === 'GET' && p === '/api/admin/hermanas') {
    const rs = (await env.DB.prepare("SELECT h.id,h.nombre,h.email,h.telefono,h.cargo_id,c.nombre cargo,h.estado,h.es_admin,h.anio_entrada,h.visible_web,h.foto_id,h.excluir_sorteo_limpieza,h.excluir_sorteo_cocina,h.pass_hash IS NOT NULL tiene_pass,h.invitada,h.ultimo_acceso FROM hermanas h LEFT JOIN cargos c ON c.id=h.cargo_id ORDER BY h.estado='Baja',h.nombre").all()).results;
    return J(rs.map(x => ({ id: x.id, nombre: x.nombre, email: x.email, telefono: x.telefono || '', cargo_id: x.cargo_id, cargo: x.cargo, estado: x.estado, es_admin: !!x.es_admin, anio_entrada: x.anio_entrada, visible_web: !!x.visible_web, foto: x.foto_id, excluir_sorteo_limpieza: !!x.excluir_sorteo_limpieza, excluir_sorteo_cocina: !!x.excluir_sorteo_cocina, cuenta: cuentaDe(x) })));
  }
  if (m === 'POST' && p === '/api/admin/hermanas') return crearHermana(env, b);
  if (m === 'PUT' && (r = p.match(/^\/api\/admin\/hermanas\/(\d+)$/))) return editarHermana(env, +r[1], b);
  if (m === 'POST' && (r = p.match(/^\/api\/admin\/hermanas\/(\d+)\/(invitar|reset)$/))) return enviarA(env, req, +r[1], r[2]);
  if (m === 'POST' && p === '/api/admin/invitar-pendientes') return E('Las bienvenidas se envían individualmente desde cada hermana.', 400);
  if (m === 'GET' && p === '/api/admin/cargos') return J((await env.DB.prepare('SELECT c.id,c.nombre,c.permiso,(SELECT COUNT(*) FROM hermanas h WHERE h.cargo_id=c.id) usos FROM cargos c ORDER BY c.orden,c.id').all()).results);
  if (m === 'POST' && p === '/api/admin/cargos') return cargoGuardar(env, null, b);
  if ((m === 'PUT' || m === 'DELETE') && (r = p.match(/^\/api\/admin\/cargos\/(\d+)$/))) return m === 'PUT' ? cargoGuardar(env, +r[1], b) : cargoBorrar(env, +r[1]);
  if (m === 'GET' && p === '/api/admin/noticias') return J((await env.DB.prepare('SELECT id,titulo,texto,fecha,imagen_id imagen,url,tipo,slug,alt FROM noticias ORDER BY fecha DESC,id DESC').all()).results);
  if (m === 'POST' && p === '/api/admin/noticias') return noticiaGuardar(env, me, null, b);
  if ((m === 'PUT' || m === 'DELETE') && (r = p.match(/^\/api\/admin\/noticias\/(\d+)$/))) {
    if (m === 'PUT') return noticiaGuardar(env, me, +r[1], b);
    const n = await env.DB.prepare('SELECT imagen_id FROM noticias WHERE id=?').bind(+r[1]).first();
    await env.DB.prepare('DELETE FROM noticias WHERE id=?').bind(+r[1]).run();
    if (n) await borrarImagen(env, n.imagen_id);
    return J({ ok: true });
  }
  if (m === 'PUT' && p === '/api/admin/hitos') {
    const hs = (Array.isArray(b.hitos) ? b.hitos : []).map(h => ({ a: String(h.anio || '').trim().slice(0, 20), t: String(h.texto || '').trim().slice(0, 800) })).filter(h => h.a && h.t).slice(0, 40);
    await env.DB.batch([env.DB.prepare('DELETE FROM hitos'), ...hs.map((h, i) => env.DB.prepare('INSERT INTO hitos(anio,texto,orden) VALUES(?,?,?)').bind(h.a, h.t, i))]);
    return J({ ok: true, total: hs.length });
  }
  return E('No encontrado', 404);
}

async function crearHermana(env, b) {
  const nombre = String(b.nombre || '').trim(), email = String(b.email || '').trim().toLowerCase() || null;
  const telefono = b.telefono ? normalizarTelefono(b.telefono) : null;
  if (nombre.length < 2 || nombre.length > 80) return E('Escribe el nombre de la hermana');
  if (email && !emailOk(email)) return E('El correo no es válido');
  if (b.telefono && !telefono) return E('El teléfono no es válido. Escribe el prefijo internacional, por ejemplo +34 600 000 000.');
  const cargo = b.cargo_id ? +b.cargo_id : (await env.DB.prepare("SELECT id FROM cargos WHERE nombre='Hermana'").first())?.id ?? null;
  const anio = b.anio_entrada ? +b.anio_entrada : null;
  try {
    const r = await env.DB.prepare('INSERT INTO hermanas(nombre,email,telefono,cargo_id,anio_entrada,visible_web) VALUES(?,?,?,?,?,?)').bind(nombre, email, telefono, cargo, anio, b.visible_web ? 1 : 0).run();
    return J({ ok: true, id: r.meta.last_row_id });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return E('Ese correo ya está registrado', 409);
    throw e;
  }
}
async function editarHermana(env, id, b) {
  const cur = await env.DB.prepare('SELECT * FROM hermanas WHERE id=?').bind(id).first();
  if (!cur) return E('No encontrada', 404);
  const nombre = b.nombre !== undefined ? String(b.nombre).trim() : cur.nombre;
  const email = b.email !== undefined ? String(b.email).trim().toLowerCase() || null : cur.email;
  const telefono = b.telefono !== undefined ? (String(b.telefono).trim() ? normalizarTelefono(b.telefono) : null) : cur.telefono;
  const estado = b.estado ?? cur.estado, esAdmin = b.es_admin !== undefined ? (b.es_admin ? 1 : 0) : cur.es_admin;
  if (nombre.length < 2 || nombre.length > 80) return E('Escribe el nombre de la hermana');
  if (email && !emailOk(email)) return E('El correo no es válido');
  if (b.telefono !== undefined && String(b.telefono).trim() && !telefono) return E('El teléfono no es válido. Escribe el prefijo internacional, por ejemplo +34 600 000 000.');
  if (!['Activa', 'Pasiva', 'Baja'].includes(estado)) return E('Estado no válido');
  if (cur.es_admin && (!esAdmin || estado === 'Baja')) {
    const n = await env.DB.prepare("SELECT COUNT(*) n FROM hermanas WHERE es_admin=1 AND estado!='Baja' AND id!=?").bind(id).first();
    if (n.n === 0) return E('Tiene que quedar al menos una administradora activa');
  }
  let foto = cur.foto_id;
  if (b.quitar_foto) { await borrarImagen(env, foto); foto = null; }
  if (b.foto) {
    const nuevo = await guardarImagen(env, b.foto);
    if (!nuevo) return E('La foto no es válida o pesa demasiado');
    await borrarImagen(env, foto); foto = nuevo;
  }
  const cargo = b.cargo_id !== undefined ? (b.cargo_id ? +b.cargo_id : null) : cur.cargo_id;
  const anio = b.anio_entrada !== undefined ? (b.anio_entrada ? +b.anio_entrada : null) : cur.anio_entrada;
  const vis = b.visible_web !== undefined ? (b.visible_web ? 1 : 0) : cur.visible_web;
  const excluirLimpieza = b.excluir_sorteo_limpieza !== undefined ? (b.excluir_sorteo_limpieza ? 1 : 0) : Number(cur.excluir_sorteo_limpieza || 0);
  const excluirCocina = b.excluir_sorteo_cocina !== undefined ? (b.excluir_sorteo_cocina ? 1 : 0) : Number(cur.excluir_sorteo_cocina || 0);
  try {
    await env.DB.prepare('UPDATE hermanas SET nombre=?,email=?,telefono=?,cargo_id=?,estado=?,es_admin=?,anio_entrada=?,visible_web=?,foto_id=?,excluir_sorteo_limpieza=?,excluir_sorteo_cocina=? WHERE id=?').bind(nombre, email, telefono, cargo, estado, esAdmin, anio, vis, foto, excluirLimpieza, excluirCocina, id).run();
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return E('Ese correo ya está registrado', 409);
    throw e;
  }
  if (estado === 'Baja') await env.DB.prepare('DELETE FROM sesiones WHERE hermana_id=?').bind(id).run();
  return J({ ok: true, foto });
}
async function enviarA(env, req, id, que) {
  const h = await env.DB.prepare('SELECT id,nombre,email,telefono,estado FROM hermanas WHERE id=?').bind(id).first();
  if (!h) return E('No encontrada', 404);
  if (h.estado === 'Baja') return E('Está dada de baja');
  if (que === 'invitar') {
    if (!h.telefono) return E('Añade primero el teléfono de WhatsApp de esta hermana');
    const tok = rand(32), horas = 168;
    await env.DB.prepare('DELETE FROM tokens WHERE hermana_id=?').bind(h.id).run();
    await env.DB.prepare('INSERT INTO tokens VALUES(?,?,?,?)').bind(await sha(tok), h.id, 'invitacion', Date.now() + horas * 36e5).run();
    const link = `${origin(env, req)}/zona/#/clave/${tok}`;
    await env.DB.prepare("UPDATE hermanas SET invitada=datetime('now') WHERE id=?").bind(h.id).run();
    const mensaje = `¡Hola, ${h.nombre}! Te damos la bienvenida a la Zona hermana de Las Tribulaciones de Sara. Desde aquí podrás consultar la información y realizar las gestiones del cuartel. Para activar tu acceso y crear tu contraseña, entra en este enlace personal (válido durante 7 días): ${link}`;
    return J({ ok:true, whatsapp:`https://wa.me/${h.telefono}?text=${encodeURIComponent(mensaje)}` });
  }
  if (!h.telefono) return E('Añade primero el teléfono de WhatsApp de esta hermana');
  const tok = rand(32), horas = 24;
  await env.DB.prepare('DELETE FROM tokens WHERE hermana_id=?').bind(h.id).run();
  await env.DB.prepare('INSERT INTO tokens VALUES(?,?,?,?)').bind(await sha(tok), h.id, 'reset', Date.now() + horas * 36e5).run();
  const link = `${origin(env, req)}/zona/#/clave/${tok}`;
  const mensaje = `¡Hola, ${h.nombre}! Te enviamos un enlace para crear una nueva contraseña de acceso a la Zona hermana de Las Tribulaciones de Sara. El enlace es personal y caduca en 24 horas: ${link}`;
  return J({ ok:true, whatsapp:`https://wa.me/${h.telefono}?text=${encodeURIComponent(mensaje)}` });
}
async function cargoGuardar(env, id, b) {
  const nombre = String(b.nombre || '').trim(), permiso = b.permiso || 'none';
  if (nombre.length < 2 || nombre.length > 40) return E('Escribe el nombre del cargo');
  if (!['none', 'tes', 'actas'].includes(permiso)) return E('Permiso no válido');
  try {
    if (id) await env.DB.prepare('UPDATE cargos SET nombre=?,permiso=? WHERE id=?').bind(nombre, permiso, id).run();
    else await env.DB.prepare('INSERT INTO cargos(nombre,permiso,orden) VALUES(?,?,(SELECT COALESCE(MAX(orden),0)+1 FROM cargos))').bind(nombre, permiso).run();
  } catch (e) { if (String(e.message).includes('UNIQUE')) return E('Ya existe un cargo con ese nombre', 409); throw e; }
  return J({ ok: true });
}
async function cargoBorrar(env, id) {
  const c = await env.DB.prepare('SELECT nombre,(SELECT COUNT(*) FROM hermanas WHERE cargo_id=cargos.id) usos FROM cargos WHERE id=?').bind(id).first();
  if (!c) return E('No encontrado', 404);
  if (c.nombre === 'Hermana') return E('El cargo "Hermana" no se puede borrar');
  if (c.usos) return E('Hay hermanas con este cargo. Cámbiales el cargo antes de borrarlo.', 409);
  await env.DB.prepare('DELETE FROM cargos WHERE id=?').bind(id).run();
  return J({ ok: true });
}
async function noticiaGuardar(env, me, id, b) {
  const titulo = String(b.titulo || '').trim(), texto = String(b.texto || '').trim();
  const alt = String(b.alt || '').trim().slice(0, 250);
  const tipo = b.tipo === 'cronica' ? 'cronica' : 'noticia';
  const fecha = String(b.fecha || '').trim() || new Date().toISOString().slice(0,10);
  if (titulo.length < 3 || titulo.length > 150) return E('Escribe un título');
  if (texto.length < 3 || texto.length > 6000) return E('Escribe el texto de la publicación');
  const fechaValida = /^\d{4}-\d{2}-\d{2}$/.test(fecha) && !Number.isNaN(Date.parse(fecha+'T00:00:00Z')) && new Date(fecha+'T00:00:00Z').toISOString().slice(0,10) === fecha;
  if (!fechaValida) return E('Selecciona una fecha válida');
  const url = String(b.url || '').trim();
  if (url) {
    if (url.length > 500) return E('El enlace es demasiado largo');
    let u;
    try { u = new URL(url); } catch { return E('Introduce una URL válida de Instagram o Facebook'); }
    const host = u.hostname.toLowerCase();
    const social = host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'facebook.com' || host.endsWith('.facebook.com') || host === 'fb.watch' || host.endsWith('.fb.watch') || host === 'fb.com' || host.endsWith('.fb.com');
    if (u.protocol !== 'https:' || !social) return E('El enlace debe ser de Instagram o Facebook y comenzar por https://');
  }
  let img = null;
  if (b.imagen) { img = await guardarImagen(env, b.imagen); if (!img) return E('La foto no es válida o pesa demasiado'); }
  if (!id) {
    const r = await env.DB.prepare('INSERT INTO noticias(titulo,texto,fecha,imagen_id,autor_id,url,tipo,slug,alt) VALUES(?,?,?,?,?,?,?,?,?)').bind(titulo, texto, fecha, img, me.id, url || null, tipo, null, alt || null).run();
    const slug = await slugUnico(env.DB, tipo, titulo, r.meta.last_row_id);
    await env.DB.prepare('UPDATE noticias SET slug=? WHERE id=?').bind(slug, r.meta.last_row_id).run();
    return J({ ok: true, id: r.meta.last_row_id, slug });
  }
  const cur = await env.DB.prepare('SELECT imagen_id,alt FROM noticias WHERE id=?').bind(id).first();
  if (!cur) return E('No encontrada', 404);
  let nueva = cur.imagen_id;
  if (b.quitar_imagen || img) { await borrarImagen(env, cur.imagen_id); nueva = img; }
  const slug = await slugUnico(env.DB, tipo, titulo, id);
  await env.DB.prepare('UPDATE noticias SET titulo=?,texto=?,fecha=?,imagen_id=?,url=?,tipo=?,slug=?,alt=? WHERE id=?').bind(titulo, texto, fecha, nueva, url || null, tipo, slug, b.alt !== undefined ? (alt || null) : cur.alt, id).run();
  return J({ ok: true, slug });
}
