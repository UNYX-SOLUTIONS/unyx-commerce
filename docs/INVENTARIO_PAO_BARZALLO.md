# Inventario del frontend de Pao Barzallo

Fecha: 2026-12-20  
Alcance: auditoría de solo lectura previa a la integración del Hero.  
Proyecto auditado:
`C:\Users\yosto\Documents\Trabajos\_UNYX\demos_unyx\Paola Barzallo Luxviajes\paola_luxviajes_demo`

No se rediseñó la página ni se sustituyeron componentes existentes. La única
integración funcional realizada es la sección **Hero** de `/demo`.

## Stack y rutas

- React 19, Vite 7, TypeScript, Tailwind CSS 4, Lucide React.
- `src/main.tsx` decide la vista según la ruta:
  - `/`: propuesta comercial (`App`), sin cambios.
  - `/demo`: landing de Pao Barzallo (`DemoApp`), con Hero conectado al CMS.
  - `/demo?cmsPreview=1`: renderer de vista previa (`PaoCmsPreview`), usado por
    el editor de UNYX Commerce en un iframe.
  - `/privacidad`, `/terminos`: legales (`DemoLegalPage`).
  - `/sobre-mi`, `/shop`, `/asesorias`, `/checkout`, `/mi-cuenta`: ecosistema
    (`EcosystemApp`), sin cambios en esta fase.
- Proxy de desarrollo en `vite.config.ts`: `/api` → `http://localhost:8090`
  (configurable con `VITE_UNYX_DEV_PROXY_TARGET`).

## Secciones y componentes de la landing (`/demo`)

| Sección / componente | Archivo | Datos actuales | Propiedades administrables propuestas |
|---|---|---|---|
| Header / navegación | `src/demo/DemoHeader.tsx` | Logotipo textual, `demoNav`, iconos de cuenta y carrito | Logotipo, enlaces, orden, visibilidad, iconos autorizados (pendiente) |
| **Hero** | `src/demo/DemoHero.tsx` | Título `Pao Barzallo.`, descripción, `hero-cafe.jpg` + variantes WebP, estrella, CTA `Agenda ya ↗ → #asesorias`, fondo `#390c0e` | **Integrado**: título, descripción, imagen escritorio/móvil, encuadre, estrella decorativa, CTA y destino, color de fondo, degradado y visibilidad |
| Cinta de identidad | `src/demo/IdentityStrip.tsx` | Frases `TRAVEL`, `BUSINESS`, `LIFESTYLE`, `EXPLORE MORE`, `LIVE FULLY` | Frases, separadores, color y animación permitida (pendiente) |
| Sobre mí | `src/demo/AboutSection.tsx` | Textos, `about-newyork.jpg`, `about-dunes.jpg`, sello circular | Título, texto seguro, galería, sello y CTA (pendiente) |
| Asesorías | `src/demo/AdvisorySection.tsx` | Servicios y textos estáticos | Referencias a servicios, orden, textos y CTA (pendiente) |
| Shop destacado | `src/demo/ShopSection.tsx` + `FeaturedGuideSection.tsx` | Guías y precios desde `shopGuides.ts` | Referencias a productos, orden, texto y CTA (pendiente) |
| Newsletter / contacto | `src/demo/NewsletterSection.tsx` | Textos y enlaces estáticos | Texto, campos configurados y destino (pendiente) |
| Footer | `src/demo/DemoFooter.tsx` | Redes, contacto, legales y crédito | Enlaces, redes, texto y visibilidad (pendiente) |
| Back link de demo | `src/demo/DemoBackLink.tsx` | Enlace a propuesta | Elemento de demo, no editable |

Otros recursos: `src/demo/demoData.ts` (contacto y navegación),
`src/demo/legalData.ts` / `legalDocs.ts`, `src/demo/shopGuides.ts`,
`public/pao/` (imágenes originales y `public/pao/optimized/` con variantes WebP)
y `src/components/PaoImage.tsx` (carga optimizada con `srcSet` y fallback).

## Valores importados al CMS

El seed del CMS crea el tenant `pao-barzallo`, el sitio activo y la página
`inicio` publicada con estos valores tomados del Hero existente:

| Propiedad CMS | Valor importado |
|---|---|
| `headline` | `Pao Barzallo.` |
| `description` | `La experiencia te acompaña en esta nueva aventura.` |
| `desktopImageId` | `seed-pao-hero-cafe-1600.webp` (1600×816, 59 508 bytes, alt `Paola Barzallo en un retrato cálido de cafetería`) |
| `mobileImageId` | `null` (se usa la imagen de escritorio en móvil) |
| `focalPoint` | `{ "x": 0, "y": 1 }` (equivalente a `left bottom` original) |
| `imageFit` | `cover` |
| `decorativeStar` | `true` |
| `cta` | `Agenda ya` → sección `asesorias` (`#asesorias`) |
| `backgroundColor` | `#390c0e` |
| `gradient` | desactivado (`#390c0e` → `#282322`, 135°) para conservar el fondo sólido aprobado |
| `visible` | `true` |

## Conservación del diseño

- Se mantuvieron clases, estructura visual, animaciones, tipografías
  (`font-pao-display` / `font-pao-body`), paleta y comportamiento responsive.
- El renderer React de Pao (`DemoHero`) es la única implementación visual: lo
  consumen la página pública `/demo` y la vista previa del editor UNYX mediante
  el mismo componente. Se eliminó la vista previa genérica duplicada de UNYX.
- El único ajuste CSS fue parametrizar el color del degradado superior del Hero
  con `--pao-hero-bg` (valor por defecto `--color-pao-wine`, visualmente
  idéntico) para reflejar el color de fondo configurable.

## Clasificación de responsabilidades (Fase 4)
- **CMS**: textos editoriales de Hero, Barra de palabras, Sobre mí, Asesorías (editorial/pasos), Shop (editorial/selección), Newsletter, Header, Footer, SEO, legal aprobado y páginas editoriales superiores.
- **Comercio**: catálogo, productos, precios, estados, guías y checkout (fuente actual intacta).
- **Reservas**: servicios, duración, disponibilidad, agenda y BookingModal (fuente actual intacta).
- **Configuración**: identidad visual/tokens y menús globales.
Detalle de integración en `docs/VALIDACION_CMS_COMPLETO_PAO.md`.
