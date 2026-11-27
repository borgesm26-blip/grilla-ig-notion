# Grilla IG en Notion

Tu feed de Instagram dentro de Notion, armado directo desde tu calendario de contenido.
Sin rehacer la grilla en Canva cada vez que cambiás algo.

[![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https://github.com/borgesm26-blip/grilla-ig-notion)

## Qué hace

1. Muestra tu grilla al lado de tu plan de contenido, leída de tu calendario de Notion.
2. Arrastrás un post y Notion cambia las fechas solo.
3. Tocás un post y lo ves en grande: copy, carrusel y video.
4. Tu clienta aprueba o pide cambios con una nota, desde la grilla.
5. Pestañas Grilla, Reels, Stories y Pilares de contenido.
6. Perfil completo: foto, nombre, bio, link y destacadas.
7. Hasta 3 posts fijados.
8. 9 o 12 posts, botón "Ver más" hasta 60, vista de 3 o 5 columnas.
9. Filtro por estado y por aprobación.
10. Imágenes desde Notion, desde un link o desde Canva.
11. Una grilla por cliente: link editora para vos, link clienta para ella.
12. Modo claro y oscuro. Anda en compu y celular.
13. Gratis: Notion gratis + Netlify gratis + GitHub gratis.

## Instalación

Guía paso a paso con capturas: `guia/guia.pdf`.

## Columnas que lee del calendario

| Columna | Tipo | Para qué |
|---|---|---|
| Nombre | Título | Nombre del post |
| Fecha | Fecha | Orden de la grilla (más nuevo arriba) |
| Portada | Archivos | Imágenes o videos. Varias = carrusel |
| Link visual | URL | Imagen, video o Canva sin subir archivo |
| Cliente | Selección | Para separar grillas por cliente |
| Fijado | Casilla | Fija el post arriba (máx. 3) |
| Tipo | Selección | Post, Carrusel, Reel o Story |
| Estado | Estado | Para el filtro |
| Copy | Texto | Se ve al abrir el post |
| Pilar | Selección | Pestaña Pilares, con el color de Notion |
| Aprobación | Selección | Por revisar, Aprobado o Cambios |
| Nota clienta | Texto | Lo que escribe la clienta |

Los nombres pueden variar un poco: el widget también reconoce "Imagen", "Cover", "Cuenta", "Formato", "Caption", etc.

La integración de Notion necesita **Leer contenido** y **Actualizar contenido** (para arrastrar y aprobar).

## Base Perfil (una fila por cliente)

Cliente (título), Usuario, Nombre, Categoría, Bio, Link, Foto, Publicaciones, Seguidores, Seguidos, Destacadas.
En Destacadas subís las imágenes: el nombre del archivo es el título (ej: `Tips.png`).

## Para quien lo modifica

1. `public/` el widget (`index.html`) y el asistente (`setup.html`).
2. `netlify/functions/notion.mjs` lee y escribe Notion con el token guardado en `NOTION_TOKEN`. Solo escribe Fecha, Aprobación y Nota, y solo en páginas del calendario del link. Reordenar exige la clave de editora (HMAC del token).
3. Sin dependencias ni paso de build.
