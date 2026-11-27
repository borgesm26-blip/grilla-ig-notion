(() => {
  // =========================================================
  // Configuración (viene del link que arma /setup.html)
  // =========================================================
  const params = new URLSearchParams(location.search);
  const cfg = {
    cal: params.get("cal") || "",
    perfil: params.get("perfil") || "",
    cliente: params.get("cliente") || "",
    filas: params.get("filas") === "4" ? 4 : 3,
    cols: params.get("cols") === "5" ? 5 : 3,
    tema: params.get("tema") || "auto",
    modo: params.get("modo") === "clienta" ? "clienta" : "editora",
    k: params.get("k") || "",
  };
  const demo = !cfg.cal;
  const clienta = cfg.modo === "clienta";
  const puedeArrastrar = !clienta && (demo || !!cfg.k);
  const MAX = 60;

  const $ = (id) => document.getElementById(id);
  const claveLocal = "grilla-ig:" + (cfg.cliente || cfg.cal || "demo");

  // Preferencias del visor (opcionales, si el navegador lo permite)
  const guardado = leerLocal();
  const vista = {
    filas: guardado.filas || cfg.filas,
    cols: guardado.cols || cfg.cols,
    tema: guardado.tema || cfg.tema,
    filtro: guardado.filtro || "",
    tab: "grilla",
    limite: 0,
  };
  let datos = null;

  function leerLocal() {
    try { return JSON.parse(localStorage.getItem(claveLocal)) || {}; } catch { return {}; }
  }
  function guardarLocal() {
    try {
      localStorage.setItem(claveLocal, JSON.stringify({
        filas: vista.filas, cols: vista.cols, tema: vista.tema, filtro: vista.filtro,
      }));
    } catch {}
  }

  // =========================================================
  // Tema y menú "Vista"
  // =========================================================
  const oscuroSistema = matchMedia("(prefers-color-scheme: dark)");
  function temaActual() {
    return vista.tema === "oscuro" || (vista.tema === "auto" && oscuroSistema.matches) ? "oscuro" : "claro";
  }
  function aplicarVista() {
    document.documentElement.dataset.theme = temaActual();
    $("widget").classList.toggle("cols-5", vista.cols === 5);
    $("widget").classList.toggle("editora", puedeArrastrar);
    document.querySelectorAll(".segmento").forEach((seg) => {
      const actual = seg.dataset.grupo === "tema" ? temaActual() : String(vista[seg.dataset.grupo]);
      seg.querySelectorAll("button").forEach((b) => b.classList.toggle("activo", b.dataset.valor === actual));
    });
  }
  oscuroSistema.addEventListener?.("change", aplicarVista);

  document.querySelectorAll(".segmento").forEach((seg) =>
    seg.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      const g = seg.dataset.grupo;
      vista[g] = g === "tema" ? b.dataset.valor : Number(b.dataset.valor);
      if (g !== "tema") vista.limite = 0;
      aplicarVista(); guardarLocal(); pintarGrilla();
    })
  );

  const btnVista = $("btn-vista"), popover = $("popover");
  btnVista.addEventListener("click", (e) => {
    e.stopPropagation();
    popover.hidden = !popover.hidden;
    btnVista.setAttribute("aria-expanded", String(!popover.hidden));
  });
  document.addEventListener("click", (e) => {
    if (!popover.hidden && !e.target.closest(".menu-vista")) {
      popover.hidden = true; btnVista.setAttribute("aria-expanded", "false");
    }
  });

  // =========================================================
  // Filtro, pestañas y "ver más"
  // =========================================================
  $("filtro").addEventListener("change", (e) => {
    vista.filtro = e.target.value; vista.limite = 0;
    guardarLocal(); pintarGrilla();
  });

  document.querySelectorAll(".tab").forEach((t) =>
    t.addEventListener("click", () => {
      vista.tab = t.dataset.tab; vista.limite = 0;
      document.querySelectorAll(".tab").forEach((x) => {
        x.classList.toggle("activo", x === t);
        x.setAttribute("aria-selected", String(x === t));
      });
      pintarGrilla();
    })
  );

  $("ver-mas").addEventListener("click", () => {
    vista.limite = Math.min(MAX, limiteActual() + vista.cols * 4);
    pintarGrilla();
  });

  function limiteBase() { return vista.filas * vista.cols; }
  function limiteActual() { return Math.max(vista.limite || 0, limiteBase()); }

  function armarFiltro(posts) {
    const sel = $("filtro");
    const estados = [...new Set(posts.map((p) => p.estado).filter(Boolean))];
    const aprob = ["Por revisar", "Aprobado", "Cambios"].filter((a) => posts.some((p) => p.aprobacion === a));
    let html = '<option value="">Todos</option>';
    if (estados.length) html += '<optgroup label="Estado">' + estados.map((e) => `<option value="estado:${esc(e)}">${esc(e)}</option>`).join("") + "</optgroup>";
    if (aprob.length) html += '<optgroup label="Aprobación">' + aprob.map((a) => `<option value="aprob:${a}">${a}</option>`).join("") + "</optgroup>";
    sel.innerHTML = html;
    const existe = [...sel.options].some((o) => o.value === vista.filtro);
    if (!existe) vista.filtro = "";
    sel.value = vista.filtro;
    $("filtro").closest(".filtro").hidden = !estados.length && !aprob.length;
  }

  function pasaFiltro(p) {
    if (!vista.filtro) return true;
    const [tipo, valor] = [vista.filtro.slice(0, vista.filtro.indexOf(":")), vista.filtro.slice(vista.filtro.indexOf(":") + 1)];
    return tipo === "estado" ? p.estado === valor : p.aprobacion === valor;
  }

  // =========================================================
  // Carga desde Notion
  // =========================================================
  $("btn-refresh").addEventListener("click", cargar);

  async function cargar() {
    const btn = $("btn-refresh");
    btn.classList.add("girando"); btn.disabled = true;
    estado("Leyendo Notion…");
    try {
      datos = demo ? datosDemo() : await pedir();
      armarFiltro(datos.posts);
      pintarPerfil(datos.perfil, datos.posts.filter((p) => p.tipo !== "story").length);
      pintarGrilla();
      estado("Actualizado " + horaCorta());
      if (demo) {
        aviso('Esto es una DEMO: probá arrastrar, abrir un post y aprobar. <a href="setup.html" target="_blank">Conectá tu calendario acá</a>.');
      } else if (!datos.perfil && cfg.perfil) {
        aviso(`No encontré "${esc(cfg.cliente)}" en tu base Perfil. Revisá que el nombre del cliente sea igual en las dos bases.`);
      } else {
        aviso("");
      }
    } catch (e) {
      estado("");
      aviso(esc(e.message), "error");
    } finally {
      btn.classList.remove("girando"); btn.disabled = false;
    }
  }

  async function pedir() {
    const q = new URLSearchParams({ cal: cfg.cal });
    if (cfg.perfil) q.set("perfil", cfg.perfil);
    if (cfg.cliente) q.set("cliente", cfg.cliente);
    return api("/api/notion?" + q);
  }

  async function enviar(cuerpo) {
    return api("/api/notion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cal: cfg.cal, ...cuerpo }),
    });
  }

  async function api(url, opciones = {}) {
    let res;
    try {
      res = await fetch(url, { cache: "no-store", ...opciones });
    } catch {
      throw new Error("Sin conexión. Revisá internet y tocá Refresh.");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.mensaje || "Algo falló con Notion. Tocá Refresh.");
    return data;
  }

  // =========================================================
  // Perfil
  // =========================================================
  function pintarPerfil(p, totalPosts) {
    p = p || {};
    $("usuario").textContent = p.usuario || "tu_usuario";
    $("foto").src = p.foto || avatarVacio();
    $("n-posts").textContent = formato(p.publicaciones || totalPosts);
    $("n-seguidores").textContent = formato(p.seguidores || 0);
    $("n-seguidos").textContent = formato(p.seguidos || 0);
    $("nombre").textContent = p.nombre || "";
    $("categoria").textContent = p.categoria || "";
    $("bio").textContent = p.bio || "";
    const link = $("link");
    link.textContent = (p.link || "").replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
    link.href = p.link ? (/^https?:/.test(p.link) ? p.link : "https://" + p.link) : "#";

    const cont = $("destacadas");
    cont.innerHTML = "";
    (p.destacadas || []).forEach((d) => {
      const el = document.createElement("div");
      el.className = "destacada";
      el.innerHTML = `<div class="circulo"><img alt=""></div><span></span>`;
      el.querySelector("img").src = d.url;
      el.querySelector("span").textContent = d.nombre;
      cont.appendChild(el);
    });
  }

  // =========================================================
  // Grilla
  // =========================================================
  // Si dos posts tienen la misma fecha, se respeta el último orden que armaste arrastrando.
  const rango = new Map();
  const porFecha = (a, b) =>
    (b.fecha || "").localeCompare(a.fecha || "") || (rango.get(a.id) ?? 1e9) - (rango.get(b.id) ?? 1e9);

  function listaDeTab() {
    const posts = (datos?.posts || []).filter((p) => p.medios?.length || p.portada || vista.tab === "pilares");
    const visibles = posts.filter(pasaFiltro);
    if (vista.tab === "reels") return { lista: visibles.filter((p) => p.tipo === "reel").sort(porFecha), fijados: 0 };
    if (vista.tab === "stories") return { lista: visibles.filter((p) => p.tipo === "story").sort(porFecha), fijados: 0 };

    const feed = visibles.filter((p) => p.tipo !== "story");
    const fijados = feed.filter((p) => p.fijado).sort(porFecha).slice(0, 3);
    const resto = feed.filter((p) => !fijados.includes(p)).sort(porFecha);
    return { lista: [...fijados, ...resto], fijados: fijados.length };
  }

  const AYUDAS = {
    grilla: () => (puedeArrastrar ? "Arrastrá un post para cambiar su fecha. Tocá para verlo." : "Tocá un post para verlo."),
    reels: () => "Solo los posts de tipo Reel.",
    stories: () => 'Los posts de tipo Story. No aparecen en la grilla.',
    pilares: () => "Cada color es un pilar de contenido.",
  };

  function pintarGrilla() {
    if (!datos) return;
    const grilla = $("grilla");
    const { lista, fijados } = listaDeTab();
    const limite = Math.min(limiteActual(), MAX);
    const mostrar = lista.slice(0, limite);

    grilla.innerHTML = "";
    grilla.style.setProperty("--cols", vista.cols);
    grilla.classList.toggle("vertical", vista.tab === "reels" || vista.tab === "stories");
    $("ayuda-tab").textContent = AYUDAS[vista.tab]();

    mostrar.forEach((p, i) => {
      const fijo = vista.tab === "grilla" && i < fijados;
      const movible = puedeArrastrar && (vista.tab === "grilla" || vista.tab === "pilares") && i >= fijados && !!p.fecha;
      grilla.appendChild(vista.tab === "pilares" ? tilePilar(p, fijo, movible) : tile(p, fijo, movible));
    });

    const minimo = vista.tab === "grilla" ? limiteBase() : 0;
    for (let i = mostrar.length; i < minimo; i++) {
      const v = document.createElement("div");
      v.className = "post vacio";
      if (i === mostrar.length) v.textContent = vista.filtro ? "No hay más posts con este filtro" : "Subí una portada en Notion y tocá Refresh";
      grilla.appendChild(v);
    }
    if (!mostrar.length && minimo === 0) {
      const v = document.createElement("div");
      v.className = "post vacio";
      v.textContent = vista.tab === "reels" ? "No hay reels todavía" : vista.tab === "stories" ? 'Poné Tipo "Story" en un post' : "Nada para mostrar";
      grilla.appendChild(v);
    }

    $("ver-mas").hidden = lista.length <= mostrar.length || mostrar.length >= MAX;
  }

  function tile(p, fijo, movible) {
    const a = document.createElement("div");
    a.className = "post" + (movible ? " movible" : "");
    a.dataset.id = p.id;
    a.tabIndex = 0;
    a.setAttribute("role", "button");
    a.setAttribute("aria-label", p.titulo || "Post");

    a.appendChild(miniatura(p));

    const marca = fijo ? ICONOS.fijado : ICONOS[p.tipo];
    if (marca) {
      const m = document.createElement("span");
      m.className = "marca" + (fijo || p.tipo === "reel" ? " relleno" : "");
      m.innerHTML = marca;
      a.appendChild(m);
    }
    agregarPunto(a, p);
    agregarHover(a, p);
    return a;
  }

  function tilePilar(p, fijo, movible) {
    const a = document.createElement("div");
    a.className = "post pilar" + (movible ? " movible" : "");
    a.dataset.id = p.id;
    a.tabIndex = 0;
    a.setAttribute("role", "button");
    a.style.background = COLORES[p.pilarColor] || COLORES.default;
    a.innerHTML = `<b></b><span></span>`;
    a.querySelector("b").textContent = p.pilar || "Sin pilar";
    a.querySelector("span").textContent = p.titulo || "";
    agregarPunto(a, p);
    return a;
  }

  function miniatura(p) {
    const m = (p.medios || [])[0] || { tipo: "imagen", url: p.portada };
    const imagen = (p.medios || []).find((x) => x.tipo === "imagen");
    if (imagen || (m.tipo === "canva" && m.thumb)) {
      const img = document.createElement("img");
      img.loading = "lazy"; img.alt = ""; img.draggable = false;
      img.src = imagen ? imagen.url : m.thumb;
      img.onerror = () => imagenVencida(img);
      return img;
    }
    if (m.tipo === "video") {
      const v = document.createElement("video");
      v.src = m.url + "#t=0.1";
      v.muted = true; v.playsInline = true; v.preload = "metadata"; v.loop = true;
      v.onerror = () => imagenVencida(v);
      return v;
    }
    if (m.tipo === "canva" && m.embed) {
      const f = document.createElement("iframe");
      f.src = m.embed; f.loading = "lazy"; f.title = "Diseño de Canva"; f.tabIndex = -1;
      return f;
    }
    const vacio = document.createElement("span");
    return vacio;
  }

  function imagenVencida(el) {
    const padre = el.parentElement;
    el.remove();
    if (padre) { padre.classList.add("vacio"); padre.prepend(document.createTextNode("Imagen vencida. Tocá Refresh.")); }
  }

  function agregarPunto(el, p) {
    if (!p.aprobacion) return;
    const d = document.createElement("span");
    d.className = "punto " + CLASE_APROB[p.aprobacion];
    d.title = p.aprobacion;
    el.appendChild(d);
  }

  function agregarHover(el, p) {
    const h = document.createElement("span");
    h.className = "info-hover";
    h.innerHTML = `<b></b><span></span>`;
    h.querySelector("b").textContent = p.titulo || "";
    h.querySelector("span").textContent = [fechaCorta(p.fecha), p.estado].filter(Boolean).join(" · ");
    el.appendChild(h);
    const video = el.querySelector("video");
    if (video) {
      el.addEventListener("mouseenter", () => video.play().catch(() => {}));
      el.addEventListener("mouseleave", () => { video.pause(); });
    }
  }

  const CLASE_APROB = { "Por revisar": "revisar", Aprobado: "ok", Cambios: "mal" };
  const COLORES = {
    default: "#e3e2e0", gray: "#e3e2e0", brown: "#eee0da", orange: "#fadec9", yellow: "#fdecc8",
    green: "#dbeddb", blue: "#d3e5ef", purple: "#e8deee", pink: "#f5e0e9", red: "#ffe2dd",
  };
  const ICONOS = {
    fijado: `<svg viewBox="0 0 24 24"><path d="M15.5 2.5 21.5 8.5l-2.2.7-3.7 3.7.4 4.6-1.6 1.6-4-4-5.2 5.2-1-1 5.2-5.2-4-4L7 8.5l4.6.4 3.7-3.7z"/></svg>`,
    carrusel: `<svg viewBox="0 0 24 24"><rect x="7" y="7" width="14" height="14" rx="2"/><path d="M17 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h2"/></svg>`,
    reel: `<svg viewBox="0 0 24 24"><path d="M6 4.5v15l13-7.5z"/></svg>`,
    post: "",
    story: "",
  };

  // =========================================================
  // Tocar un post / arrastrarlo
  // =========================================================
  const grillaEl = $("grilla");
  let arrastre = null;
  let ignorarClick = false;

  grillaEl.addEventListener("click", (e) => {
    if (ignorarClick) { ignorarClick = false; return; }
    const t = e.target.closest(".post[data-id]");
    if (t) abrirModal(t.dataset.id);
  });
  grillaEl.addEventListener("keydown", (e) => {
    const t = e.target.closest(".post[data-id]");
    if (t && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); abrirModal(t.dataset.id); }
  });

  grillaEl.addEventListener("pointerdown", (e) => {
    const t = e.target.closest(".post.movible");
    if (!t || e.button > 0) return;
    arrastre = { tile: t, x: e.clientX, y: e.clientY, id: e.pointerId, activo: false, tactil: e.pointerType !== "mouse", timer: null };
    if (arrastre.tactil) {
      arrastre.timer = setTimeout(() => arrastre && empezarArrastre(e.clientX, e.clientY), 350);
    }
  });

  window.addEventListener("pointermove", (e) => {
    if (!arrastre || e.pointerId !== arrastre.id) return;
    const dx = e.clientX - arrastre.x, dy = e.clientY - arrastre.y;
    if (!arrastre.activo) {
      if (Math.hypot(dx, dy) > 8) {
        if (arrastre.tactil) { clearTimeout(arrastre.timer); arrastre = null; return; } // es scroll
        empezarArrastre(e.clientX, e.clientY);
      } else return;
    }
    moverArrastre(e.clientX, e.clientY);
  });

  window.addEventListener("pointerup", terminarArrastre);
  window.addEventListener("pointercancel", () => terminarArrastre(null, true));
  document.addEventListener("touchmove", (e) => { if (arrastre?.activo) e.preventDefault(); }, { passive: false });
  grillaEl.addEventListener("contextmenu", (e) => { if (arrastre) e.preventDefault(); });

  function empezarArrastre(x, y) {
    const t = arrastre.tile;
    const r = t.getBoundingClientRect();
    const clon = t.cloneNode(true);
    clon.classList.add("arrastre");
    clon.style.width = r.width + "px";
    clon.style.height = r.height + "px";
    arrastre.dx = x - r.left; arrastre.dy = y - r.top;
    arrastre.clon = clon;
    arrastre.activo = true;
    arrastre.ordenInicial = idsMovibles().join(",");
    document.body.appendChild(clon);
    document.body.classList.add("arrastrando");
    t.classList.add("fantasma");
    navigator.vibrate?.(10);
    moverArrastre(x, y);
  }

  // Si arrastrás cerca del borde, la página se mueve sola.
  let autoScroll = null;
  function bucleScroll() {
    if (!arrastre?.activo) { autoScroll = null; return; }
    const y = arrastre.ultY, borde = 70;
    const v = y < borde ? -(borde - y) / 4 : y > innerHeight - borde ? (y - (innerHeight - borde)) / 4 : 0;
    if (v) { scrollBy(0, v); moverArrastre(arrastre.ultX, arrastre.ultY, true); }
    autoScroll = requestAnimationFrame(bucleScroll);
  }

  function moverArrastre(x, y, desdeScroll) {
    const { clon, tile: t } = arrastre;
    if (!desdeScroll) { arrastre.ultX = x; arrastre.ultY = y; }
    if (!autoScroll) autoScroll = requestAnimationFrame(bucleScroll);
    clon.style.left = x - arrastre.dx + "px";
    clon.style.top = y - arrastre.dy + "px";
    const debajo = document.elementFromPoint(x, y)?.closest(".post.movible");
    if (!debajo || debajo === t) return;
    const hermanos = [...grillaEl.children];
    const desde = hermanos.indexOf(t), hasta = hermanos.indexOf(debajo);
    grillaEl.insertBefore(t, desde < hasta ? debajo.nextSibling : debajo);
  }

  function terminarArrastre(e, cancelado) {
    if (!arrastre) return;
    clearTimeout(arrastre.timer);
    const a = arrastre;
    arrastre = null;
    if (!a.activo) return;
    a.clon.remove();
    a.tile.classList.remove("fantasma");
    document.body.classList.remove("arrastrando");
    ignorarClick = true;
    setTimeout(() => { ignorarClick = false; }, 50);
    const ids = idsMovibles();
    if (cancelado || ids.join(",") === a.ordenInicial) { pintarGrilla(); return; }
    guardarOrden(ids);
  }

  function idsMovibles() {
    return [...grillaEl.querySelectorAll(".post.movible")].map((el) => el.dataset.id);
  }

  async function guardarOrden(ids) {
    const lista = ids.map((id) => buscarPost(id)).filter(Boolean);
    const fechas = lista.map((p) => p.fecha).sort().reverse();
    const anteriores = new Map(lista.map((p) => [p.id, p.fecha]));
    const cambios = [];
    lista.forEach((p, i) => {
      rango.set(p.id, i);
      if (p.fecha !== fechas[i]) { p.fecha = fechas[i]; cambios.push({ id: p.id, fecha: fechas[i] }); }
    });
    pintarGrilla();
    if (!cambios.length) return;

    if (demo) { estado("Orden cambiado (demo)"); return; }
    estado("Guardando en Notion…");
    try {
      await enviar({ accion: "reordenar", k: cfg.k, cambios });
      estado(`Guardado ${horaCorta()} · ${cambios.length} fecha${cambios.length > 1 ? "s" : ""}`);
    } catch (err) {
      lista.forEach((p) => { p.fecha = anteriores.get(p.id); });
      pintarGrilla();
      estado("");
      aviso(esc(err.message), "error");
    }
  }

  function buscarPost(id) { return datos?.posts.find((p) => p.id === id); }

  // =========================================================
  // Ventana del post (modal) + aprobación
  // =========================================================
  const modal = $("modal");
  let postAbierto = null;
  let foco = null;

  function abrirModal(id) {
    const p = buscarPost(id);
    if (!p) return;
    postAbierto = p;
    foco = document.activeElement;

    const car = $("m-carrusel");
    car.innerHTML = "";
    const medios = p.medios?.length ? p.medios : p.portada ? [{ tipo: "imagen", url: p.portada }] : [];
    medios.forEach((m) => {
      const s = document.createElement("div");
      s.className = "slide";
      if (p.tipo === "reel" || p.tipo === "story") s.style.aspectRatio = "9 / 16";
      if (m.tipo === "video") {
        s.innerHTML = `<video controls playsinline preload="metadata"></video>`;
        s.firstChild.src = m.url;
      } else if (m.tipo === "canva" && m.embed) {
        s.innerHTML = `<iframe allowfullscreen title="Diseño de Canva"></iframe>`;
        s.firstChild.src = m.embed;
      } else {
        s.innerHTML = `<img alt="">`;
        s.firstChild.src = m.tipo === "canva" ? m.thumb : m.url;
      }
      car.appendChild(s);
    });
    car.scrollLeft = 0;
    $("m-puntos").innerHTML = medios.length > 1 ? medios.map((_, i) => `<i class="${i ? "" : "activo"}"></i>`).join("") : "";
    actualizarFlechas();

    const perfil = datos.perfil || {};
    $("m-foto").src = perfil.foto || avatarVacio();
    $("m-usuario").textContent = perfil.usuario || "tu_usuario";
    $("m-titulo").textContent = p.titulo || "";
    $("m-meta").textContent = [fechaLarga(p.fecha), NOMBRE_TIPO[p.tipo], p.estado, p.pilar].filter(Boolean).join(" · ");
    $("m-copy").textContent = p.copy || "";
    $("m-nota").value = p.nota || "";
    pintarEstadoAprob(p);

    const enlace = $("m-notion");
    enlace.hidden = !p.url || clienta;
    if (p.url) enlace.href = p.url;

    modal.hidden = false;
    document.body.style.overflow = "hidden";
    $("modal").querySelector(".modal-cerrar").focus();
  }

  function cerrarModal() {
    modal.hidden = true;
    document.body.style.overflow = "";
    modal.querySelectorAll("video").forEach((v) => v.pause());
    $("m-carrusel").innerHTML = "";
    postAbierto = null;
    foco?.focus?.();
  }

  function pintarEstadoAprob(p) {
    const el = $("m-estado");
    const a = p.aprobacion;
    el.innerHTML = a
      ? `<span class="punto ${CLASE_APROB[a]}" style="background:var(--${CLASE_APROB[a] === "ok" ? "ok" : CLASE_APROB[a] === "mal" ? "mal" : "revisar"})"></span>${esc(a)}`
      : "Sin revisar";
  }

  modal.addEventListener("click", (e) => { if (e.target.closest("[data-cerrar]")) cerrarModal(); });
  document.addEventListener("keydown", (e) => {
    if (modal.hidden) return;
    if (e.key === "Escape") cerrarModal();
    if (e.target.tagName === "TEXTAREA") return;
    if (e.key === "ArrowRight") mover(1);
    if (e.key === "ArrowLeft") mover(-1);
  });

  const car = $("m-carrusel");
  $("m-prev").addEventListener("click", () => mover(-1));
  $("m-next").addEventListener("click", () => mover(1));
  car.addEventListener("scroll", () => { actualizarFlechas(); }, { passive: true });
  function indiceSlide() { return Math.round(car.scrollLeft / (car.clientWidth || 1)); }
  function mover(d) { car.scrollTo({ left: (indiceSlide() + d) * car.clientWidth, behavior: "smooth" }); }
  function actualizarFlechas() {
    const n = car.children.length, i = indiceSlide();
    $("m-prev").hidden = n < 2 || i <= 0;
    $("m-next").hidden = n < 2 || i >= n - 1;
    [...$("m-puntos").children].forEach((d, j) => d.classList.toggle("activo", j === i));
  }

  $("m-aprobar").addEventListener("click", () => aprobar("Aprobado"));
  $("m-cambios").addEventListener("click", () => {
    if (!$("m-nota").value.trim()) { $("m-nota").focus(); $("m-nota").placeholder = "Contanos qué cambiar"; return; }
    aprobar("Cambios");
  });

  async function aprobar(estadoNuevo) {
    const p = postAbierto;
    if (!p) return;
    const nota = $("m-nota").value.trim();
    const botones = modal.querySelectorAll(".m-botones button");
    botones.forEach((b) => (b.disabled = true));
    try {
      if (!demo) await enviar({ accion: "aprobar", id: p.id, estado: estadoNuevo, nota });
      p.aprobacion = estadoNuevo; p.nota = nota;
      pintarEstadoAprob(p);
      armarFiltro(datos.posts);
      pintarGrilla();
      estado((estadoNuevo === "Aprobado" ? "Aprobado " : "Cambios pedidos ") + horaCorta() + (demo ? " (demo)" : ""));
      setTimeout(cerrarModal, 450);
    } catch (err) {
      aviso(esc(err.message), "error");
      cerrarModal();
    } finally {
      botones.forEach((b) => (b.disabled = false));
    }
  }

  const NOMBRE_TIPO = { post: "Post", carrusel: "Carrusel", reel: "Reel", story: "Story" };

  // =========================================================
  // Utilidades
  // =========================================================
  function estado(t) { $("estado").textContent = t; }
  function aviso(html, tipo) {
    const el = $("aviso");
    el.hidden = !html;
    el.innerHTML = html;
    el.className = "aviso" + (tipo ? " " + tipo : "");
  }
  function esc(s) { return String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]); }
  function horaCorta() { return new Date().toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" }); }
  function aFecha(f) { return new Date(f + (f.length === 10 ? "T12:00" : "")); }
  function fechaCorta(f) { return f ? aFecha(f).toLocaleDateString("es", { day: "numeric", month: "short" }) : ""; }
  function fechaLarga(f) { return f ? aFecha(f).toLocaleDateString("es", { weekday: "short", day: "numeric", month: "long" }) : ""; }
  function formato(n) {
    const s = String(n).trim();
    const num = Number(s.replace(/[.,\s]/g, ""));
    if (!/^\d[\d.,\s]*$/.test(s) || !isFinite(num)) return s;
    if (num >= 1e6) return (num / 1e6).toFixed(1).replace(/\.0$/, "").replace(".", ",") + " M";
    if (num >= 1e4) return (num / 1e3).toFixed(1).replace(/\.0$/, "").replace(".", ",") + " mil";
    return String(num).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }
  function avatarVacio() {
    return "data:image/svg+xml," + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#c7c7c7"/><circle cx="50" cy="40" r="18" fill="#fff"/><path d="M18 92c4-20 18-28 32-28s28 8 32 28" fill="#fff"/></svg>`);
  }

  // =========================================================
  // Demo (cuando todavía no hay calendario conectado)
  // =========================================================
  function tile9(a, b, txt, i, alto = 400) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 ${alto}">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
      <rect width="300" height="${alto}" fill="url(#g)"/>
      <circle cx="${60 + (i * 47) % 180}" cy="${90 + (i * 61) % (alto - 180)}" r="${40 + (i * 13) % 50}" fill="#fff" opacity=".14"/>
      <text x="150" y="${alto / 2 + 5}" text-anchor="middle" font-family="Georgia,serif" font-size="30" font-weight="700" fill="#fff">${txt}</text></svg>`;
    return "data:image/svg+xml," + encodeURIComponent(svg);
  }
  function datosDemo() {
    const paleta = [
      ["#f6a5c0", "#c84b7a", "Tip #1"], ["#2b2d42", "#8d99ae", "Detrás<tspan x='150' dy='34'>de escena</tspan>"],
      ["#ffd6a5", "#e76f51", "Nuevo"], ["#a8dadc", "#457b9d", "3 errores"], ["#cdb4db", "#6d597a", "Antes y<tspan x='150' dy='34'>después</tspan>"],
      ["#f4a261", "#9c4a1a", "Reel"], ["#b7e4c7", "#2d6a4f", "Lanzamiento"], ["#ffafcc", "#a2d2ff", "Clienta<tspan x='150' dy='34'>feliz</tspan>"],
      ["#264653", "#2a9d8f", "Guía"], ["#e9c46a", "#bc6c25", "Promo"], ["#f8edeb", "#d8a48f", "Rutina"], ["#3d405b", "#e07a5f", "FAQ"],
      ["#90e0ef", "#0077b6", "Sorteo"], ["#ffc8dd", "#cdb4db", "Story<tspan x='150' dy='34'>encuesta</tspan>"], ["#caffbf", "#52b788", "Story<tspan x='150' dy='34'>turnos</tspan>"],
      ["#fde2e4", "#e5989b", "Mito vs<tspan x='150' dy='34'>realidad</tspan>"], ["#d8e2dc", "#84a59d", "Paso<tspan x='150' dy='34'>a paso</tspan>"],
    ];
    const tipos = ["post", "carrusel", "post", "reel", "carrusel", "reel", "post", "post", "carrusel", "post", "reel", "post", "post", "story", "story", "carrusel", "post"];
    const pilares = [["Educar", "blue"], ["Conectar", "pink"], ["Vender", "green"], ["Inspirar", "yellow"]];
    const estados = ["Listo", "Listo", "En diseño", "Listo", "Idea", "Listo", "En diseño", "Listo", "Listo", "Idea", "Listo", "Listo", "En diseño", "Listo", "Idea", "Listo", "Listo"];
    const aprob = ["Aprobado", "Por revisar", "", "Aprobado", "Cambios", "Por revisar", "", "Aprobado", "", "", "Aprobado", "", "", "Por revisar", "", "", ""];
    const copys = [
      "El error #1 que veo en consulta: limpiar de más.\n\nTu piel necesita menos de lo que creés. Guardá este post para tu próxima rutina.",
      "Así se ve un martes en el estudio. Café, música y mucha piel feliz.",
      "",
    ];
    const hoy = new Date();
    const posts = paleta.map(([a, b, t], i) => {
      const vertical = tipos[i] === "reel" || tipos[i] === "story";
      const portada = tile9(a, b, t, i, vertical ? 533 : 400);
      const medios = [{ tipo: "imagen", url: portada }];
      if (tipos[i] === "carrusel") {
        medios.push({ tipo: "imagen", url: tile9(b, a, "Slide 2", i + 3) }, { tipo: "imagen", url: tile9(a, "#222", "Slide 3", i + 5) });
      }
      const [pilar, color] = pilares[i % 4];
      return {
        id: "demo" + i, url: null, titulo: t.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "),
        fecha: new Date(hoy - (i - 4) * 2 * 864e5).toISOString().slice(0, 10),
        medios, portada, tipo: tipos[i], fijado: i === 4 || i === 8,
        estado: estados[i], pilar, pilarColor: color,
        aprobacion: aprob[i], nota: aprob[i] === "Cambios" ? "Cambiar la foto de portada por una más clara." : "",
        copy: copys[i % 3], clientes: [],
      };
    });
    const dest = [["Tips", "#f6a5c0", "#c84b7a"], ["Clientas", "#a8dadc", "#457b9d"], ["Promos", "#e9c46a", "#bc6c25"], ["Proceso", "#cdb4db", "#6d597a"], ["FAQ", "#b7e4c7", "#2d6a4f"]];
    return {
      perfil: {
        usuario: "estudio.luz", nombre: "Estudio Luz", categoria: "Estética",
        bio: "Piel sana, sin vueltas.\nTurnos por DM o en el link.\nBuenos Aires",
        link: "estudioluz.com", publicaciones: "128", seguidores: "12400", seguidos: "310",
        foto: tile9("#f6a5c0", "#6d597a", "EL", 3),
        destacadas: dest.map(([n, a, b], i) => ({ nombre: n, url: tile9(a, b, "", i) })),
      },
      posts,
      clientes: [],
    };
  }

  // =========================================================
  // Inicio
  // =========================================================
  $("foto").src = avatarVacio();
  $("etiqueta-modo").hidden = !clienta;
  aplicarVista();
  cargar();
})();
