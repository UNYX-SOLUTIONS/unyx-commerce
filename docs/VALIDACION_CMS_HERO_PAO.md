# Validación real del CMS y primera integración Hero — Pao Barzallo

Fecha: 2026-12-20  
Entorno: Windows local, Docker Desktop iniciado, contenedores UNYX Commerce,
PostgreSQL 16, backend Express/Prisma y frontend React/Vite.  
Estado: **validación integral completada en entorno local/pruebas** (no
producción).

## 1. Validación del entorno

| Comprobación | Resultado |
|---|---|
| Docker Desktop | Se inició el proceso; daemon disponible (`docker info` OK, Server 29.6.1) |
| Contenedores | `unyx-commerce-db`, `unyx-commerce-backend` y `unyx-commerce-frontend` levantados con `pnpm docker:up`, todos healthy/running |
| PostgreSQL | Conexión desde backend OK, base `unyx_commerce` en `postgres:5432` (puerto host 5434) |
| Migraciones | `pnpm migrate:local` aplicó `20261220000000_init` y `20261220010000_cms` sobre volumen limpio |
| Seed | `pnpm seed:local` creó usuarios, tenant/site Pao Barzallo, tema, menús, página `inicio` publicada y media WebP del Hero; idempotente en re-ejecución |
| Persistencia | Tras `docker compose restart`, se mantuvieron 2 tenants, 3 páginas, 3 assets y el contenido publicado; los archivos de `/api/uploads/...` siguieron sirviendo 200 |
| Superadministrador | Login OK (`SUPER_ADMIN`), visualiza todos los clientes |
| Administrador de cliente | Login OK (`CLIENT_ADMIN`, Pao Barzallo), solo ve su tenant/sitio |
| Segundo cliente de prueba | Tenant `validacion-dos` creado vía API y admin de prueba creado en la BD local; su login solo ve su tenant |
| Aislamiento | Admin Pao → sitio Dos: `403 FORBIDDEN_TENANT`; admin Dos → sitio Pao: `403 FORBIDDEN_TENANT`; Storefront de Dos no expone datos de Pao |
| Credenciales | Credenciales locales definidas con `SEED_*` en `.env` no versionado; las credenciales del seed siguen siendo solo de desarrollo, no se usaron en producción |

Nota: el `docker-compose.yml` no pasaba `SEED_SUPERADMIN_PASSWORD` ni
`SEED_CLIENT_ADMIN_PASSWORD` al contenedor de seed; se corrigió para que las
variables de `.env` se apliquen en `prisma:seed`.

## 2. Auditoría funcional del CMS (API y datos reales)

Se ejecutó una suite funcional contra la API real en Docker: **20 comprobaciones
OK, 0 fallos**.

- Login de superadmin y administrador de cliente.
- Aislamiento de `/tenants` para `CLIENT_ADMIN`.
- Seed Hero Pao con título, imagen importada, `decorativeStar: true`,
  `focalPoint {x:0,y:1}` y degradado desactivado.
- Asset semilla `seed-pao-hero-cafe-1600.webp` 1600×816, 59 508 bytes, servido
  por `/api/uploads/...`.
- Storefront site y página: tema, menús, revisión publicada y mapa `page.assets`.
- Caché condicional: `ETag` + `If-None-Match` → `304 Not Modified`.
- Creación de página, guardado de borrador (nueva revisión sin alterar la
  publicada), borrador no visible en Storefront (404), publicación explícita.
- Sección oculta: borrador v3 no altera la publicada; al publicar, Storefront
  devuelve 0 bloques ocultos.
- Historial y restauración: restaurar crea nueva revisión y al publicar
  recupera el contenido original.
- Multimedia: subida (dimensiones leídas), referencias por sección, bloqueo de
  borrado en uso (409), reemplazo conservando ID y referencias, actualización de
  alt.
- Archivo de página: Storefront devuelve 404.
- Identidad visual: actualización de tema e incremento de revisión.
- Menús: orden y visibilidad respetados por el menú público; los ocultos no se
  exponen.
- Aislamiento Storefront entre clientes.

### Inconsistencias encontradas y corregidas

1. **Secciones ocultas en Storefront**: el servicio devolvía bloques con
   `visible: false`; ahora se excluyen y se ordenan por `position`, con prueba.
2. **ETag/304**: Express no emitía 304 con el ETag automático en este montaje;
   el controller Storefront ahora calcula ETag estable del JSON publicado,
   responde 304 con `If-None-Match` y envía `Cache-Control: public, max-age=0,
   must-revalidate`.
3. **Seed/env Docker**: faltaban las variables `SEED_*` en el entorno del
   backend de compose; corregido.
4. **Contrato de assets**: el cliente de Pao leía `assets` en la raíz; el
   contrato real es `page.assets`. Corregido y cubierto por pruebas.
5. **Vista previa duplicada**: UNYX mantenía un `HeroPreview` genérico; se
   reemplazó por la vista previa con el renderer real de Pao.

## 3. Integración Hero con Pao Barzallo

Frontend auditado e integrado:
`demos_unyx/Paola Barzallo Luxviajes/paola_luxviajes_demo`. Ver
`docs/INVENTARIO_PAO_BARZALLO.md` y `docs/INTEGRACION_STOREFRONT_PAO.md`.

- `DemoHero` acepta contenido del CMS conservando DOM, clases, tipografías,
  colores, animaciones y responsive originales.
- Propiedades administrables conectadas: título, descripción, imagen escritorio,
  imagen móvil (`<picture>`), encuadre (`cover|contain` y punto focal X/Y),
  estrella decorativa (`decorativeStar`), texto y destino del CTA, color de fondo,
  degradado y visibilidad.
- Seed importa los valores y el WebP real del Hero de Pao.
- Vista previa del editor UNYX: iframe a `/demo?cmsPreview=1` con
  `postMessage`; compone el Hero con `DemoHero` real (se verificó en navegador
  headless: título, descripción, CTA, estrella, imagen del CMS y fondo).
- Caché local + ETag + respaldo estático/caché ante fallos de red.

## 4. Flujo de publicación comprobado

Secuencia real ejecutada con API + frontend Pao en `http://localhost:5174/demo`
(renderizado con navegador headless, sin recompilar el frontend):

1. Admin de Pao inicia sesión y selecciona el sitio Pao Barzallo.
2. Estado inicial publicado (v3 restaurada del diseño original) visible en `/demo`.
3. Edición del Hero: nueva descripción, CTA `Reserva tu asesoría`, estrella
   oculta, nuevo punto focal, fondo `#2a090b` y degradado. Se guarda borrador
   (v4).
4. El borrador **no** aparece en Storefront ni en `/demo` (sigue v3).
5. Se publica v4; `/demo` muestra la nueva descripción y CTA sin recompilar.
6. Se restaura la revisión original (v5) y se publica; `/demo` vuelve al diseño
   y textos originales.

Resultados de la suite:

- UNYX Commerce: `pnpm lint`, `pnpm type-check`, `pnpm test` (backend **38**,
  frontend **8**) y `pnpm build` OK.
- Pao Barzallo: `pnpm type-check`, `pnpm test` (**11** pruebas) y `pnpm build`
  OK.
- Verificación responsive móvil: viewport 390 px, `scrollWidth = 390`,
  descripción con ancho 342 px y borde derecho 366 px (sin desbordamiento).
- `docker compose config` válido y stack completo ejecutándose.

## 5. Evidencias visuales

| Evidencia | Archivo |
|---|---|
| Hero original con valores importados del CMS (antes) | `docs/evidence/hero-01-before.png` |
| Hero editado y publicado desde UNYX Commerce (después) | `docs/evidence/hero-02-after-publish.png` |
| Hero restaurado y republicado desde historial | `docs/evidence/hero-03-restored.png` |
| Editor UNYX con vista previa del renderer real de Pao | `docs/evidence/hero-04-editor-preview.png` |
| Hero responsive móvil (390 px) | `docs/evidence/hero-05-mobile.png` |

Las capturas se generaron con Microsoft Edge headless contra los servidores
locales; la captura del editor se tomó autenticado como admin de Pao y se
comprobó el contenido del iframe vía CDP. `hero-01-before.png` y
`hero-03-restored.png` tienen el mismo SHA-256
(`79AC7122…A435506`), evidenciando que la restauración recupera exactamente el
estado visual original. El modo `?cmsPreview=1` añade
`meta robots=noindex,nofollow`.

## 6. Datos de prueba locales

El volumen Docker local conserva el tenant de validación `validacion-dos` con su
usuario `admin@validacion-dos.demo`, además de páginas/imágenes de validación en
Pao (archivadas o en borrador, nunca visibles públicamente). Son datos de
desarrollo/pruebas; para reiniciar limpio: `docker compose --env-file .env down -v`
y volver a ejecutar migraciones y seed. No usar estas credenciales ni datos en
producción.
