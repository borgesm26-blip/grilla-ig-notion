// Función de Netlify: lee y escribe el calendario y el perfil en Notion.
// El navegador no puede hablar directo con Notion, por eso existe este "puente".
//
// GET  /api/notion?cal=ID&perfil=ID&cliente=Nombre     lee todo
// POST /api/notion  { accion: "aprobar",   cal, id, estado, nota }
// POST /api/notion  { accion: "reordenar", cal, k, cambios: [{ id, fecha }] }
// POST /api/notion  { accion: "clave",     cal, final }   arma el link editora

import { createHmac, timingSafeEqual } from "node:crypto";

const API = "https://api.notion.com/v1";
const VERSION_NUEVA = "2025-09-03";
const VERSION_VIEJA = "2022-06-28";

const NOMBRES = {
  titulo: ["nombre", "titulo", "título", "name"],
  fecha: ["fecha", "publicación", "publicacion", "date", "día"],
  portada: ["portada", "cover", "imagen", "foto", "archivo"],
  linkVisual: ["link visual", "link imagen", "link canva", "canva", "link video"],
  fijado: ["fijado", "fijar", "pin", "pinned"],
  tipo: ["tipo", "formato", "type"],
  estado: ["estado", "status"],
  cliente: ["cliente", "cuenta", "marca", "client"],
  copy: ["copy", "caption", "texto", "descripción", "descripcion"],
  pilar: ["pilar", "pilares", "pillar", "categoría de contenido"],
  aprobacion: ["aprobación", "aprobacion", "approval", "revisión", "revision"],
  nota: ["nota clienta", "nota cliente", "nota", "comentario", "feedback"],
};

export const config = { path: "/api/notion" };

export default async (req) => {
  const token = process.env.NOTION_TOKEN;
  if (!token) {
    return responder(
      {
        error: "falta_token",
        mensaje:
          "Falta el token de Notion. En Netlify: Site configuration > Environment variables > NOTION_TOKEN.",
      },
      500
    );
  }

  try {
    if (req.method === "POST") return await escribir(req, token);
    if (req.method === "GET") return await leer(new URL(req.url), token);
    return responder({ error: "metodo", mensaje: "Método no permitido." }, 405);
  } catch (e) {
    return responder({ error: e.codigo || "notion", mensaje: e.message }, e.status || 502);
  }
};

// ---------- Lectura ----------

async function leer(url, token) {
  const calId = limpiarId(url.searchParams.get("cal"));
  const perfilId = limpiarId(url.searchParams.get("perfil"));
  const cliente = (url.searchParams.get("cliente") || "").trim();

  if (!calId) throw fallo(400, "falta_calendario", "Falta el link del calendario.");

  const [filasCal, filasPerfil] = await Promise.all([
    leerBase(calId, token, "calendario"),
    perfilId ? leerBase(perfilId, token, "perfil") : Promise.resolve([]),
  ]);

  const todos = await Promise.all(filasCal.map(leerPost));
  const clientes = new Set(todos.flatMap((p) => p.clientes).filter(Boolean));

  const posts = todos.filter(
    (p) => !cliente || p.clientes.length === 0 || coincide(p.clientes, cliente)
  );

  const perfiles = filasPerfil.map(leerPerfil);
  for (const p of perfiles) if (p.cliente) clientes.add(p.cliente);
  const perfil =
    (cliente && perfiles.find((p) => coincide([p.cliente], cliente))) ||
    (cliente ? null : perfiles[0]) ||
    null;

  return responder({ posts, perfil, clientes: [...clientes].sort() });
}

// ---------- Escritura ----------

async function escribir(req, token) {
  const body = await req.json().catch(() => null);
  if (!body) throw fallo(400, "pedido", "Pedido inválido.");

  const calId = limpiarId(body.cal);
  if (!calId) throw fallo(400, "falta_calendario", "Falta el link del calendario.");

  if (body.accion === "clave") {
    const final = String(body.final || "").trim();
    if (final.length < 6 || !token.endsWith(final)) {
      throw fallo(403, "clave", "Esos caracteres no coinciden con el final de tu token.");
    }
    return responder({ k: claveEditora(token, calId) });
  }

  if (body.accion === "aprobar") {
    const estado = ["Por revisar", "Aprobado", "Cambios"].includes(body.estado) ? body.estado : null;
    if (!estado) throw fallo(400, "estado", "Estado de aprobación inválido.");
    const nota = String(body.nota || "").slice(0, 1900);
    const pagina = await paginaDelCalendario(body.id, calId, token);
    const props = pagina.properties || {};

    const [nAprob, pAprob] = buscarConNombre(props, NOMBRES.aprobacion, null);
    if (!pAprob) {
      throw fallo(400, "falta_columna", 'Falta la columna "Aprobación" en tu calendario (tipo Selección).');
    }
    const cambios = { [nAprob]: valorOpcion(pAprob.type, estado) };
    const [nNota, pNota] = buscarConNombre(props, NOMBRES.nota, null);
    if (pNota && pNota.type === "rich_text") {
      cambios[nNota] = { rich_text: nota ? [{ type: "text", text: { content: nota } }] : [] };
    }
    await actualizar(body.id, cambios, token);
    return responder({ ok: true });
  }

  if (body.accion === "reordenar") {
    if (!claveValida(body.k, token, calId)) {
      throw fallo(403, "solo_editora", "Este link es de solo lectura. Para reordenar usá tu link de editora.");
    }
    const lista = Array.isArray(body.cambios) ? body.cambios.slice(0, 60) : [];
    for (const c of lista) {
      if (!/^\d{4}-\d{2}-\d{2}(T[\d:.+\-Z]+)?$/.test(String(c.fecha || ""))) {
        throw fallo(400, "fecha", "Fecha inválida.");
      }
    }
    for (const c of lista) {
      const pagina = await paginaDelCalendario(c.id, calId, token);
      const [nFecha, pFecha] = buscarConNombre(pagina.properties || {}, NOMBRES.fecha, "date");
      if (!pFecha) throw fallo(400, "falta_columna", 'Falta la columna "Fecha" en tu calendario.');
      const anterior = pFecha.date || {};
      await actualizar(
        c.id,
        { [nFecha]: { date: { start: c.fecha, ...(anterior.time_zone ? { time_zone: anterior.time_zone } : {}) } } },
        token
      );
    }
    return responder({ ok: true, cambiados: lista.length });
  }

  throw fallo(400, "accion", "Acción desconocida.");
}

function claveEditora(token, calId) {
  return createHmac("sha256", token).update("editar:" + calId).digest("hex").slice(0, 16);
}

function claveValida(k, token, calId) {
  const esperada = Buffer.from(claveEditora(token, calId));
  const recibida = Buffer.from(String(k || ""));
  return recibida.length === esperada.length && timingSafeEqual(recibida, esperada);
}

// Solo se puede tocar una página si pertenece al calendario del link.
async function paginaDelCalendario(id, calId, token) {
  const pageId = limpiarId(id);
  if (!pageId) throw fallo(400, "id", "Post inválido.");
  const r = await notion(`/pages/${pageId}`, token, VERSION_NUEVA);
  if (!r.ok) throw errorNotion(r, "post");
  const padre = r.data.parent || {};
  const base = (padre.database_id || "").replace(/-/g, "");
  if (base !== calId) throw fallo(403, "ajeno", "Ese post no es de este calendario.");
  return r.data;
}

async function actualizar(pageId, properties, token) {
  const r = await notion(`/pages/${limpiarId(pageId)}`, token, VERSION_NUEVA, { properties }, "PATCH");
  if (!r.ok) {
    if (r.status === 403 || r.data?.code === "restricted_resource") {
      throw fallo(
        403,
        "sin_permiso",
        'Tu integración no puede editar. En Notion: Conexiones > Grilla IG > Capacidades: tildá "Actualizar contenido".'
      );
    }
    throw errorNotion(r, "post");
  }
}

function valorOpcion(tipo, nombre) {
  if (tipo === "status") return { status: { name: nombre } };
  if (tipo === "rich_text") return { rich_text: [{ type: "text", text: { content: nombre } }] };
  return { select: { name: nombre } };
}

// ---------- Notion ----------

async function notion(ruta, token, version, body, metodo) {
  const res = await fetch(API + ruta, {
    method: metodo || (body ? "POST" : "GET"),
    headers: {
      Authorization: `Bearer ${token}`,
      "Notion-Version": version,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

async function leerBase(id, token, cual) {
  const base = await notion(`/databases/${id}`, token, VERSION_NUEVA);
  if (!base.ok) throw errorNotion(base, cual);
  const fuentes = base.data.data_sources || [];
  if (fuentes.length) {
    return paginar(`/data_sources/${fuentes[0].id}/query`, token, VERSION_NUEVA, cual);
  }
  return paginar(`/databases/${id}/query`, token, VERSION_VIEJA, cual);
}

async function paginar(ruta, token, version, cual) {
  const filas = [];
  let cursor;
  for (let i = 0; i < 10; i++) {
    const r = await notion(ruta, token, version, {
      page_size: 100,
      ...(cursor ? { start_cursor: cursor } : {}),
    });
    if (!r.ok) throw errorNotion(r, cual);
    filas.push(...r.data.results);
    if (!r.data.has_more) break;
    cursor = r.data.next_cursor;
  }
  return filas;
}

function errorNotion(r, cual) {
  if (r.status === 401) return fallo(401, "token_invalido", "El token de Notion no es válido. Revisalo en Netlify.");
  if (r.status === 404 || r.data?.code === "object_not_found") {
    return fallo(
      404,
      "sin_acceso",
      `No encuentro la base de ${cual}. ¿La compartiste con la integración? (··· > Conexiones > tu integración)`
    );
  }
  if (r.data?.code === "validation_error") {
    return fallo(
      400,
      "link_invalido",
      cual === "post"
        ? `Notion rechazó el cambio: ${r.data.message || "revisá las columnas"}`
        : `El link de ${cual} no es una base de datos. Copiá el link de la base, no de la página que la contiene.`
    );
  }
  if (r.status === 429) return fallo(429, "limite", "Notion está saturado. Esperá unos segundos y tocá Refresh.");
  return fallo(502, "notion", r.data?.message || "Notion no respondió. Probá de nuevo en un rato.");
}

function fallo(status, codigo, mensaje) {
  const e = new Error(mensaje);
  e.status = status;
  e.codigo = codigo;
  return e;
}

// ---------- Lectura de filas ----------

async function leerPost(fila) {
  const p = fila.properties || {};
  const archivosPortada = archivos(buscar(p, NOMBRES.portada, "files"));
  const link = texto(buscar(p, NOMBRES.linkVisual, "url"));

  const medios = archivosPortada.map((a) => ({ url: a.url, tipo: esVideo(a.url, a.nombre) ? "video" : "imagen" }));
  if (link) medios.push(await medioDeLink(link));
  if (!medios.length) {
    const tapa = portadaDePagina(fila);
    if (tapa) medios.push({ url: tapa.url, tipo: "imagen" });
  }

  const pilarProp = buscar(p, NOMBRES.pilar, null);
  const estadoProp = buscar(p, NOMBRES.estado, "status");

  return {
    id: fila.id,
    url: fila.url,
    titulo: texto(buscar(p, NOMBRES.titulo, "title")),
    fecha: fecha(buscar(p, NOMBRES.fecha, "date")),
    medios,
    portada: medios.find((m) => m.tipo === "imagen")?.url || medios[0]?.thumb || null,
    fijado: !!buscar(p, NOMBRES.fijado, "checkbox")?.checkbox,
    tipo: normalizarTipo(texto(buscar(p, NOMBRES.tipo, "select"))),
    estado: texto(estadoProp),
    clientes: valores(buscar(p, NOMBRES.cliente, "select")),
    copy: texto(buscar(p, NOMBRES.copy, null)),
    pilar: texto(pilarProp),
    pilarColor: colorOpcion(pilarProp),
    aprobacion: normalizarAprobacion(texto(buscar(p, NOMBRES.aprobacion, null))),
    nota: texto(buscar(p, NOMBRES.nota, null)),
  };
}

function leerPerfil(fila) {
  const p = fila.properties || {};
  const destacadas = archivos(
    buscar(p, ["destacadas", "highlights", "historias destacadas"], "files")
  ).map((a) => ({ url: a.url, nombre: a.nombre.replace(/\.[a-z0-9]{2,5}$/i, "") }));

  return {
    cliente:
      valores(buscar(p, ["cliente", "cuenta", "marca", "client"], "select"))[0] ||
      texto(buscar(p, ["cliente"], "title")),
    usuario: texto(buscar(p, ["usuario", "user", "username", "handle"], "rich_text")).replace(/^@/, ""),
    nombre: texto(buscar(p, ["nombre", "name", "nombre visible"], "rich_text")),
    foto: (archivos(buscar(p, ["foto", "foto de perfil", "avatar", "imagen"], "files"))[0] || {}).url || null,
    categoria: texto(buscar(p, ["categoría", "categoria", "rubro"], "rich_text")),
    bio: texto(buscar(p, ["bio", "biografía", "biografia", "descripción"], "rich_text")),
    link: texto(buscar(p, ["link", "web", "enlace", "url", "sitio"], "url")),
    publicaciones: texto(buscar(p, ["publicaciones", "posts"], "number")),
    seguidores: texto(buscar(p, ["seguidores", "followers"], "number")),
    seguidos: texto(buscar(p, ["seguidos", "following"], "number")),
    destacadas,
  };
}

// ---------- Links externos y Canva ----------

const cacheCanva = new Map();

async function medioDeLink(link) {
  const url = /^https?:\/\//i.test(link) ? link : "https://" + link;
  if (/canva\.(com|link)\//i.test(url)) {
    const embed = embedCanva(url);
    return { tipo: "canva", url, embed, thumb: await miniaturaCanva(url) };
  }
  return { url, tipo: esVideo(url) ? "video" : "imagen" };
}

function embedCanva(url) {
  const m = url.match(/canva\.com\/design\/([^/?#]+)(?:\/([^/?#]+))?/i);
  if (!m) return null;
  const clave = m[2] && !/^(edit|view|watch)$/i.test(m[2]) ? m[2] + "/" : "";
  return `https://www.canva.com/design/${m[1]}/${clave}view?embed`;
}

async function miniaturaCanva(url) {
  const guardada = cacheCanva.get(url);
  if (guardada && Date.now() - guardada.t < 30 * 60 * 1000) return guardada.thumb;
  let thumb = null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    const r = await fetch("https://www.canva.com/_oembed?url=" + encodeURIComponent(url), { signal: ctrl.signal });
    clearTimeout(timer);
    if (r.ok) thumb = (await r.json()).thumbnail_url || null;
  } catch {}
  cacheCanva.set(url, { t: Date.now(), thumb });
  return thumb;
}

function esVideo(url, nombre = "") {
  const limpio = (nombre || url.split("?")[0]).toLowerCase();
  return /\.(mp4|mov|webm|m4v)$/.test(limpio);
}

// ---------- Utilidades de propiedades ----------

const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

// Busca una propiedad por nombre (sin importar mayúsculas ni tildes).
// Si no la encuentra por nombre, usa la primera del tipo esperado.
function buscarConNombre(props, nombres, tipo) {
  const objetivos = nombres.map(norm);
  const entradas = Object.entries(props);

  const porNombre = entradas.find(([n]) => objetivos.includes(norm(n)));
  if (porNombre) return porNombre;

  const parcial = entradas.find(([n]) => objetivos.some((o) => o.length > 3 && norm(n).includes(o)));
  if (parcial) return parcial;

  const usarTipo =
    ["title", "date", "checkbox"].includes(tipo) || (tipo === "files" && nombres.includes("portada"));
  if (usarTipo) {
    const porTipo = entradas.find(([, v]) => v.type === tipo);
    if (porTipo) return porTipo;
  }
  return [null, null];
}

function buscar(props, nombres, tipo) {
  return buscarConNombre(props, nombres, tipo)[1];
}

function texto(prop) {
  if (!prop) return "";
  switch (prop.type) {
    case "title":
    case "rich_text":
      return (prop[prop.type] || []).map((t) => t.plain_text).join("");
    case "select":
    case "status":
      return prop[prop.type]?.name || "";
    case "multi_select":
      return (prop.multi_select || []).map((s) => s.name).join(", ");
    case "number":
      return prop.number == null ? "" : String(prop.number);
    case "url":
    case "email":
    case "phone_number":
      return prop[prop.type] || "";
    case "formula":
      return String(prop.formula?.[prop.formula?.type] ?? "");
    default:
      return "";
  }
}

function colorOpcion(prop) {
  if (!prop) return null;
  if (prop.type === "select" || prop.type === "status") return prop[prop.type]?.color || null;
  if (prop.type === "multi_select") return prop.multi_select?.[0]?.color || null;
  return null;
}

function valores(prop) {
  if (!prop) return [];
  if (prop.type === "multi_select") return prop.multi_select.map((s) => s.name);
  const t = texto(prop);
  return t ? [t] : [];
}

function fecha(prop) {
  return prop?.type === "date" ? prop.date?.start || null : null;
}

function archivos(prop) {
  if (!prop || prop.type !== "files") return [];
  return (prop.files || [])
    .map((f) => ({ url: f.type === "external" ? f.external?.url : f.file?.url, nombre: f.name || "" }))
    .filter((f) => f.url);
}

function portadaDePagina(fila) {
  const c = fila.cover;
  if (!c) return null;
  return { url: c.type === "external" ? c.external?.url : c.file?.url };
}

function normalizarTipo(t) {
  const s = norm(t || "");
  if (s.includes("story") || s.includes("historia")) return "story";
  if (s.includes("reel") || s.includes("video")) return "reel";
  if (s.includes("carru") || s.includes("carou")) return "carrusel";
  return "post";
}

function normalizarAprobacion(t) {
  const s = norm(t || "");
  if (!s) return "";
  if (s.startsWith("aprob")) return "Aprobado";
  if (s.includes("cambio") || s.includes("rechaz")) return "Cambios";
  return "Por revisar";
}

function coincide(lista, cliente) {
  const c = cliente.toLowerCase();
  return lista.some((x) => (x || "").toLowerCase() === c);
}

function limpiarId(valor) {
  if (!valor) return null;
  const sinQuery = String(valor).split("?")[0].split("#")[0];
  const plano = sinQuery.replace(/-/g, "");
  const m = plano.match(/[0-9a-f]{32}(?!.*[0-9a-f]{32})/i);
  return m ? m[0].toLowerCase() : null;
}

function responder(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
