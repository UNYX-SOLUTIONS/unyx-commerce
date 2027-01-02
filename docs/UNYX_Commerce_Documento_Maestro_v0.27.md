# UNYX Commerce
## Documento maestro de producto, arquitectura y alcance

**Versión:** 0.27 · Fase 10D.1 — Estabilización checkout y storefront Pao tras validación STAGING  
**Fecha:** 2026-01-02  
**Propietario del producto:** UNYX SOLUTIONS S.A.S.  
**Proyecto piloto:** Pao Barzallo  
**Estado:** Documento vivo. Fases 1–10B consolidadas + Fase 10C: Pao Barzallo independiente (frontend raíz + BFF `server/`) y UNYX Commerce como motor headless; Commerce conserva INC-18 cerrada/validada en VPS y añade INC-16 (CORP cross-origin solo para multimedia pública), INC-20 (DEV noindex independiente del CMS, PROD respeta SEO publicado con canonical `https://www.paobarzallo.com`); Pao incorpora INC-19/INC-22 (reintentos HTTPS acotados con default 180s y reconciliación atómica de registros sin rebuild/reinicio), INC-23 (Shop robusto sin pantallas blancas) e INC-24 (página CMS `shop` opcional, errores 401/403/5xx visibles); INC-21 documentado en contrato de identidad/menús. Validaciones locales: Pao frontend/BFF typecheck/build, tests raíz 71/71 (BFF 38/38), deploy scripts 10/10, Compose DEV/PROD config OK; Commerce typecheck/lint backend/frontend, nuevas pruebas CORP/SEO y suite de scripts de despliegue; backend completo no-DB con fallas esperadas por PostgreSQL local ausente. **Pendiente:** validación real VPS/navegador con imágenes R2, headers DEV/PROD, reconciliación real y Playwright; no se conectó al VPS ni se modificó DNS/Traefik/pagos/demo. `demos_unyx` intacto (`de3b9d5`). Rutas VPS Pao: `/docker/unyx-storefronts/pao-barzallo/{dev,prod}`.

---

## 1. Visión del producto

UNYX Commerce será una plataforma propia de administración de sitios web, comercio electrónico y reservas, desacoplada del diseño de cada frontend público. Permitirá que UNYX construya sitios personalizados en React o Next.js y que sus clientes gestionen contenidos y operaciones desde un panel sin editar código.

La plataforma debe resolver cuatro necesidades:

1. Administrar contenido visual y textual con libertad dentro de un diseño controlado.
2. Comercializar productos digitales, físicos y servicios reservables.
3. Gestionar pedidos, pagos, clientes, descargas y citas desde una única fuente de verdad.
4. Reutilizar la infraestructura y los módulos en distintos clientes de UNYX, con aislamiento de datos y permisos.

**Nombre provisional:** UNYX Commerce. El nombre comercial definitivo y el modelo de suscripción se validarán después.

### 1.1 Principios no negociables

- La web de cada cliente conserva su identidad, diseño y frontend.
- El administrador no es un clon de WooCommerce ni de Elementor: es una interfaz propia.
- Los cambios de contenido no requieren recompilar ni desplegar el frontend.
- La edición no puede ejecutar código arbitrario ni comprometer el sitio.
- Los datos de un cliente no son visibles para otro, ni por la interfaz ni por llamadas directas a la API.
- Los importes, la disponibilidad y las confirmaciones se validan en el servidor.
- Las funciones no implementadas deben permanecer desactivadas, nunca aparentar funcionar.
- La plataforma progresará por fases; la prioridad del piloto es que el flujo real de venta y reserva funcione de extremo a extremo.

## 2. Alcance y prioridades

| Módulo | MVP / piloto | Evolución posterior |
|---|---|---|
| Núcleo multicliente | Empresas, sitios, dominios, usuarios, permisos, auditoría básica | Planes, cobro SaaS, aprovisionamiento automático |
| CMS | Secciones editables, textos, imágenes, enlaces, orden, visibilidad, temas permitidos, borrador, publicación, historial | Constructor de plantillas, colaboración, programación editorial, multidioma |
| Multimedia | Biblioteca por cliente, recorte, alt text, versiones, imágenes optimizadas | CDN avanzado, edición colaborativa, generación de recursos |
| Catálogo | Productos digitales, servicios reservables, categorías, fichas y recomendaciones | Variantes, productos físicos, inventario, envío, paquetes |
| Comercio | Carrito, checkout invitado, pedidos, precios, impuestos configurables, descuentos básicos | Cuenta cliente completa, devoluciones complejas, multimoneda |
| Pagos | Adaptador para una pasarela aprobada, estados, confirmación verificada, registro de transacciones | Múltiples pasarelas simultáneas, conciliación avanzada |
| Descargas | PDFs privados, autorización posterior al pago, caducidad y reenvío controlado | Biblioteca personal, licencias, membresías |
| Booking | Calendarios, duración, disponibilidad, bloqueos, reserva, pago, avisos | Sincronización externa, varios recursos, reprogramación autoservicio |
| Clientes | Directorio e historial de pedidos y citas | Segmentación, fidelización |
| Notificaciones | Correos transaccionales, invitaciones y recordatorios básicos | WhatsApp, campañas, plantillas multicanal |
| Reportes | Ventas, transacciones, pedidos, reservas y exportación | Embudos, conversión, métricas SaaS |
| Integraciones | API, webhooks salientes y adaptadores | Kommo, n8n, ERP, facturación externa |

Los productos físicos deben quedar contemplados en el modelo y no habilitarse en el piloto hasta que exista un flujo completo de inventario, entrega y devoluciones. El soporte de descuentos, temas y revisiones se limita inicialmente a reglas sencillas.

## 3. Arquitectura propuesta

### 3.1 Componentes

| Componente | Elección inicial | Responsabilidad |
|---|---|---|
| Frontend público | React existente de Pao Barzallo; React/Next.js para futuros proyectos | Renderizar contenido y catálogo, carrito, checkout y agendamiento |
| Panel UNYX Commerce | React + TypeScript | Administración de sitios y operaciones |
| API | NestJS, monolito modular | Identidad, autorización, CMS, comercio, reservas, pagos e integraciones |
| Persistencia | PostgreSQL + Prisma | Datos relacionales y transaccionales |
| Objetos | MinIO o proveedor S3 compatible | Multimedia pública controlada y archivos privados |
| Trabajos asíncronos | Redis + cola de trabajos | Correos, recordatorios, eventos, vencimientos y reintentos |
| Proxy | Traefik existente si está disponible | TLS, enrutamiento por dominio |
| Despliegue | Docker Compose inicialmente | Servicios reproducibles, redes y volúmenes |

Alternativas abiertas: adoptar un motor de comercio de código abierto, sustituir el almacenamiento S3, elegir un proveedor de correo. Antes de implementar el motor comercial, evaluar mediante una prueba pequeña si una base existente reduce el esfuerzo sin limitar los servicios reservables ni el CMS propio. Si se adopta una, revisar licencia, mantenibilidad y compatibilidad en ese momento.

### 3.2 Diagrama lógico

```mermaid
flowchart TD
  PUB[Frontend público de cada cliente] -->|HTTPS API pública| API[UNYX Core API]
  ADMIN[Panel UNYX Commerce] -->|HTTPS API autenticada| API
  API --> IAM[Identidad y tenancy]
  API --> CMS[CMS y catálogo]
  API --> COM[Carrito, pedidos y pagos]
  API --> BOOK[Reservas]
  IAM --> DB[(PostgreSQL)]
  CMS --> DB
  CMS --> OBJ[(Almacenamiento S3)]
  COM --> DB
  BOOK --> DB
  COM --> PAY[Pasarela externa]
  PAY -->|Webhook verificado| COM
  COM --> Q[Cola de eventos y trabajos]
  BOOK --> Q
  Q --> WORKER[Worker]
  WORKER --> MAIL[Proveedor de correo]
  WORKER --> DB
  WORKER --> EXT[Integraciones futuras]
```

### 3.3 Dominios e infraestructura

Propuesta no vinculante:
- `commerce.unyxsolutions.com`: administrador central.
- `api-commerce.unyxsolutions.com`: API central.
- `paobarzallo.com`: sitio público a confirmar (la demo actual está en pbarzallo.unyxsolutions.com).
- `media-commerce.unyxsolutions.com`: recursos públicos optimizados, si hace falta un host propio.

En Docker se proponen servicios `admin`, `api`, `worker`, `postgres`, `redis`, `object-storage` y un job de respaldo. El proxy existente se reutilizará; no se abrirán puertos públicos de base de datos, Redis o administración del almacenamiento. Los nombres, redes y recursos se ajustarán al VPS real. Separar ambientes de desarrollo, staging y producción.

### 3.4 Organización del repositorio

```text
unyx-commerce/
  apps/
    admin/
    api/
    worker/
  packages/
    contracts/       # tipos y validaciones compartidas
    storefront-sdk/  # cliente público tipado
    ui/              # componentes propios del administrador
  infra/
    docker/
    migrations/
    backups/
  docs/
    architecture/
    api/
    operations/
  tests/
  docker-compose.yml
  .env.example
```

No guardar secretos ni credenciales reales en Git. El frontend de Pao puede seguir en su repositorio actual e integrar el SDK.

## 4. Multicliente y permisos

### 4.1 Modelo organizativo

- **Tenant:** empresa o cliente con datos aislados.
- **Site:** sitio web perteneciente a un tenant; admite más de un sitio futuro.
- **Domain:** dominio verificado y asociado a un site.
- **Membership:** vínculo de usuario con tenant y rol; una persona puede operar varios sitios autorizados.
- **Store:** configuración comercial del sitio; en el MVP se asume una tienda y moneda por sitio.

Cada recurso comercial y de contenido se asocia a su tenant/site/store pertinente. Resolver el sitio público mediante dominio registrado o un identificador público validado. En administración, obtener el tenant desde la identidad y membresía del operador; no confiar en un tenant_id enviado por el navegador.

### 4.2 Roles iniciales

| Acción | Superadmin UNYX | Admin cliente | Editor CMS | Operador comercial | Gestor reservas |
|---|---|---|---|---|---|
| Crear y configurar tenants | Sí | No | No | No | No |
| Gestionar usuarios del cliente | Acceso autorizado | Sí | No | No | No |
| Editar contenido y multimedia | Acceso autorizado | Sí | Sí | No | No |
| Publicar contenido | Acceso autorizado | Sí | Según permiso | No | No |
| Gestionar catálogo y precios | Acceso autorizado | Sí | No | Sí | No |
| Consultar pedidos y clientes | Acceso autorizado | Sí | No | Sí | Solo datos mínimos de cita |
| Configurar pagos y secretos | Acceso restringido | Permiso explícito | No | No | No |
| Gestionar disponibilidad y citas | Acceso autorizado | Sí | No | Según permiso | Sí |
| Autorizar reembolsos | Permiso explícito | Permiso explícito | No | Según permiso | No |
| Reportes | Acceso autorizado | Sí | No | Sí | Solo reservas |

El acceso de soporte UNYX debe estar auditado y mostrar claramente el cliente activo; evitar la navegación global de datos personales por defecto. Aplicar autorización por recurso, no solo por ruta. Probar aislamiento con al menos dos tenants. Considerar RLS de PostgreSQL como defensa adicional, con pruebas de contexto y conexiones; no sustituye la autorización de la API.

## 5. Diseño del panel administrativo

Interfaz visual propia UNYX: navegación lateral, encabezado con sitio activo, búsqueda, estados claros y diseño responsive. Cada tabla deberá contar con estados de carga, vacío, error, confirmación de acciones destructivas y paginación cuando proceda.

| Ventana | Contenido y acciones principales |
|---|---|
| Acceso | Inicio de sesión, recuperación, gestión de sesión y MFA para roles sensibles |
| Selector de empresa/sitio | Cambiar contexto autorizado sin mezclar datos |
| Dashboard | Pedidos, ventas netas y brutas definidas, pagos pendientes, próximas citas, atajos |
| Páginas | Listar, crear desde plantilla aprobada, editar, previsualizar, publicar, restaurar |
| Editor de página | Árbol de secciones, panel de propiedades y vista previa real |
| Identidad visual | Paleta, tipografías permitidas, logo, estilos de botones y espaciado |
| Multimedia | Subir, buscar, reemplazar, recortar, añadir alt text, consultar referencias |
| Menús | Etiquetas, enlaces internos/externos, orden y visibilidad |
| Catálogo | Listado, filtros por estado/tipo/categoría, editar y archivar |
| Ficha de producto | Campos comerciales, galería, contenido de detalle, recomendaciones y disponibilidad |
| Categorías | Nombre, slug, orden, visibilidad y portada |
| Pedidos | Buscar, filtrar, ver líneas, importes, estados e historial |
| Detalle de pedido | Datos de contacto, transacciones, permisos de descarga, notas y acciones autorizadas |
| Pagos | Estado y referencia externa, eventos verificados, reembolsos y errores |
| Clientes | Datos mínimos, consentimiento cuando corresponda, historial y exportación autorizada |
| Calendario | Vistas día/semana/mes, citas, disponibilidad, bloqueos y feriados |
| Configuración de servicios | Duración, recurso, pausas, capacidad, precio y reglas de reserva |
| Cupones | Código, tipo, importe, vigencia, límites y restricciones |
| Notificaciones | Plantillas, remitente, estado de envío, reenvío y pruebas |
| Reportes | Periodos, moneda, ventas por servicio/producto, reservas y exportación |
| Integraciones | Pasarela, correo y webhooks, secretos enmascarados, estado de conexión |
| Configuración | Datos comerciales, zona horaria, moneda, políticas, dominios y SEO |
| Usuarios y auditoría | Membresías, permisos, actividad y cambios relevantes |

## 6. CMS: editor visual basado en componentes

### 6.1 Experiencia del editor

Tres zonas en escritorio:
1. Árbol de páginas y bloques: seleccionar, duplicar cuando la plantilla lo permita, reordenar y ocultar.
2. Vista previa: mostrar el frontend real con un modo de previsualización privado, también en resoluciones móvil y tablet.
3. Inspector de propiedades: campos tipados con previsualización inmediata, guardar borrador y publicar.

El administrador puede cambiar contenido y propiedades visuales permitidas sin reconstruir la interfaz. No se permitirá pegar HTML/JS/CSS arbitrario. Nuevos tipos de bloques requieren incorporarse al registro de componentes por UNYX.

### 6.2 Registro inicial de bloques

| Bloque | Campos editables |
|---|---|
| Header/navegación | Logo, enlaces, orden, visibilidad, iconos autorizados |
| Hero | Imagen escritorio/móvil, encuadre, alt, título/logo, texto, CTA, destino, fondo y degradado dentro de límites |
| Sobre mí | Título, texto enriquecido seguro, galería, sello, CTA |
| Cinta de marca | Frases, separadores, color y animación permitida |
| Asesorías destacadas | Referencias a servicios, orden, textos introductorios, CTA |
| Pasos | Etiquetas y textos de pasos, estilo autorizado |
| Shop destacado | Referencias a productos, orden, texto y CTA |
| Galería | Imágenes, leyendas, diseño permitido, carrusel opcional |
| Newsletter/contacto | Texto, campos configurados, destino de envío y estado |
| FAQ | Preguntas y respuestas si el sitio decide habilitarlo |
| Footer | Redes, contacto, enlaces legales, crédito UNYX y texto |

Los bloques son una estructura reusable, no una obligación de agregar secciones nuevas a la página existente.

### 6.3 Contrato de contenido ilustrativo

```json
{
  "type": "hero",
  "schemaVersion": 1,
  "enabled": true,
  "props": {
    "headline": "Pao Barzallo.",
    "description": "La experiencia te acompaña en esta nueva aventura.",
    "desktopImageId": "media-id",
    "mobileImageId": "media-id",
    "focalPoint": {"x": 0.0, "y": 1.0},
    "imageFit": "cover",
    "decorativeStar": true,
    "backgroundColor": "#390c0e",
    "gradient": {"enabled": false, "from": "#390c0e", "to": "#282322", "angle": 135},
    "theme": "brand-dark",
    "cta": {
      "label": "Agenda ya",
      "target": {"type": "section", "sectionKey": "asesorias"}
    }
  }
}
```

Los IDs son ejemplos. Validar el esquema y relaciones antes de guardar/publicar; validar destinos internos y URLs externas permitidas. Los tokens de diseño controlan tipografía, tamaños responsivos, contraste, colores, bordes y animaciones. El frontend debe soportar versiones de esquema compatibles.

### 6.4 Ciclo editorial

```mermaid
flowchart LR
  A[Borrador] --> B[Validación y vista previa]
  B -->|Corregir| A
  B -->|Publicar| C[Revisión publicada]
  C --> D[Frontend actualizado]
  C --> E[Historial inmutable]
  E -->|Restaurar creando nueva revisión| A
```

Publicar de forma atómica; el público solo recibe revisiones publicadas. El editor permite publicar directamente con los cambios locales pendientes: al confirmar el modal, el backend valida todo, guarda el borrador y publica en la misma transacción `Serializable`; si el borrador ya está guardado reutiliza su revisión sin duplicarla, y la publicación repetida es idempotente. Guardar borrador sigue siendo una acción independiente y toda operación concurrente se protege con `expectedDraftRevisionId` (`409 PAGE_VERSION_CONFLICT`). La vista previa del editor usa el renderer real de cada sitio (registro de renderers + iframe + `postMessage`) y no se indexa. Cada dispositivo usa un viewport virtual de referencia —Escritorio 1440×900, Tablet 768×1024, Móvil 390×844— configurable por renderer; el iframe renderiza con esas dimensiones lógicas y se escala proporcionalmente para encajar, sin modificar breakpoints responsive. Incluye zoom, ajuste automático, vista ampliada en modal, paneles contraíbles y selección de secciones por clic con bloqueo de navegación/CTAs. El Storefront publica un `ETag` estable por respuesta y `Cache-Control: public, max-age=0, must-revalidate`; el cliente envía `If-None-Match` (304 reutiliza caché) e invalida al cambiar la revisión publicada, por lo que los cambios se ven sin recompilar. Si la API falla, el frontend sirve la última revisión publicada válida guardada en caché o un respaldo estático del diseño aprobado, nunca un borrador. Para evitar configuraciones rotas, detectar referencias a imágenes, productos, enlaces o bloques inexistentes.

## 7. Catálogo y modelo comercial

Tipos:
- **DIGITAL:** producto entregado por descarga.
- **BOOKABLE_SERVICE:** servicio que requiere seleccionar un horario.
- **SERVICE:** servicio sin calendario, previsto para evolución.
- **PHYSICAL:** producto físico, previsto y desactivado en el piloto.

Campos del producto: ID, tenant/store, SKU, slug, tipo, nombre, descripciones corta y larga, estado, categoría, galería, precio, moneda, impuestos configurables, SEO, contenido de ficha, referencias de servicios/archivos y productos recomendados.

Reglas:
- Los precios se almacenan en unidades monetarias menores (centavos en USD), no en floats.
- Un producto puede estar borrador, disponible, próximamente, no disponible o archivado. Solo un producto publicado y comercialmente habilitado se puede comprar/reservar.
- Los estados visibles no sustituyen la comprobación de precio y disponibilidad en la API.
- SKU y slug únicos en su ámbito; archivar antes que eliminar productos con historial.
- Un pedido conserva snapshots de producto, precio, impuesto, descuento, moneda y totales. Editar un catálogo no modifica órdenes antiguas.
- Separar imágenes públicas de archivos vendidos privados.

### 7.1 Productos iniciales del piloto

Precios demostrativos ya usados en el diseño, pendientes de confirmación comercial.

| SKU sugerido | Producto | Tipo | Precio USD | Duración |
|---|---|---|---:|---|
| GUIDE-NYC | New York Travel Guide | Digital | 24,00 | — |
| GUIDE-EURO | Eurotrip Travel Guide | Digital | 24,00 | — |
| GUIDE-PAN | Panamá Travel Guide | Digital | 24,00 | — |
| ADV-BIZ | Impulsa tu negocio | Reservable | 85,00 | 60 min |
| ADV-BRAND | Estrategia de marca personal | Reservable | 65,00 | 45 min |
| VISA-USA | Visa Estados Unidos | Reservable | Pendiente | Pendiente |
| VISA-SCH | Visa Schengen | Reservable | Pendiente | Pendiente |
| VISA-CAN | Visa Canadá | Reservable | Pendiente | Pendiente |
| VISA-MEX | Visa México | Reservable | Pendiente | Pendiente |

Las visas no deben permitir cobros reales hasta confirmar precios, duración, disponibilidad y condiciones. Travel Essentials y Everyday Lifestyle pueden conservarse como futuras categorías sin exposición comercial habilitada.

### 7.2 Recomendaciones configurables

| Ficha | Sugerencias |
|---|---|
| New York | Visa Estados Unidos |
| Eurotrip | Visa Schengen |
| Panamá | Visa Estados Unidos y Visa Schengen, como sugerencias para futuros viajes |

Las tarjetas de recomendaciones no muestran precios y enlazan al servicio correspondiente en Shop → Visas. La relación se administra por ID y orden, no por nombres de destino en código.

## 8. Flujos de comercio, pago y descargas

### 8.1 Compra de guía

1. Cliente ve catálogo publicado y selecciona una guía.
2. El carrito contiene IDs de producto y cantidades; el servidor recalcula importes y descuentos.
3. Checkout solicita los datos necesarios de contacto/facturación y aceptación de términos aplicables.
4. Se crea pedido con snapshot económico y estado pendiente.
5. El backend inicia una transacción contra la pasarela autorizada.
6. La confirmación se valida mediante notificación autenticada y, cuando corresponda, consulta servidor a servidor; no se confía en el retorno del navegador.
7. Se compara monto, moneda, referencia de pedido e identidad de la transacción.
8. Evento idempotente: el pago se acepta una sola vez, se crean permisos de descarga y se encola el correo.
9. Cliente recibe confirmación y enlace seguro al archivo. Un error de correo no anula un pago aprobado; queda registrado y permite reintento autorizado.
10. Administrador puede consultar pedido, transacción, intentos de correo y descargas.

```mermaid
flowchart TD
  A[Guía seleccionada] --> B[Carrito validado]
  B --> C[Checkout y pedido pendiente]
  C --> D[Pasarela]
  D --> E{Confirmación verificada}
  E -->|Pendiente| F[Esperar y consultar]
  F --> E
  E -->|Rechazado| G[Informar y permitir reintento]
  E -->|Aprobado| H[Registrar pago una sola vez]
  H --> I[Crear acceso al PDF]
  I --> J[Correo y descarga segura]
```

### 8.2 Estados independientes

| Entidad | Estados propuestos |
|---|---|
| Pedido | PENDING_PAYMENT, PAID, FULFILLED, CANCELLED, PARTIALLY_REFUNDED, REFUNDED |
| Transacción | CREATED, PENDING, APPROVED, FAILED, CANCELLED, REFUNDED, PARTIALLY_REFUNDED |
| Entrega digital | PENDING, GRANTED, REVOKED, EXPIRED |
| Correo | QUEUED, SENT, FAILED; registrar aceptado por proveedor sin confundir con entrega garantizada |

En el MVP se admite un pago aprobado completo por pedido; reintentos generan transacciones separadas. La cancelación de un pedido pagado se tramita mediante el flujo de reembolso, no editando un campo libremente. Una transición permitida debe respetar el estado anterior y dejar evidencia. Conciliar pagos tardíos, discrepancias y eventos fuera de orden.

### 8.3 Entrega digital

- Bucket/objetos privados para los PDFs comerciales.
- Permiso de acceso por línea de pedido y archivo/version.
- Enlace opaco o firmado de corta duración, con redención autenticada por token de pedido o cuenta, según política.
- Límites y vigencia configurables; proteger tokens, registrar intentos y aplicar límites de abuso.
- Definir si el comprador recibe nuevas versiones de la guía o únicamente la versión comprada; política pendiente.
- No ofrecer una URL pública directa al PDF.
- Reembolso y revocación según condiciones aprobadas y derechos aplicables.

### 8.4 Pasarela y facturación

Adaptador interno: crear sesión/intento, verificar notificación, consultar estado, reembolsar si está soportado. La pasarela concreta no se determina en este documento. Usar modalidad de pago alojada o tokenizada provista por el operador; no almacenar datos completos de tarjeta ni CVV. Mantener secretos separados por ambiente y cliente.

Los correos de pedido no son comprobantes tributarios por sí mismos. Facturación, impuestos y condiciones de devolución requieren validación comercial, contable y contractual antes de producción. No establecer una tasa de impuesto universal en código.

## 9. Reservas y asesorías

### 9.1 Modelo

- Cada servicio tiene duración, precio, modalidad, calendario/recurso, buffers antes/después, anticipación mínima, ventana máxima, capacidad y zona horaria.
- Disponibilidad semanal más excepciones y bloqueos.
- Piloto: un recurso principal de atención, sesiones virtuales, zona America/Guayaquil; evitar que Paola tenga dos servicios reservados a la vez.
- Mostrar fechas/horas claramente con zona indicada. Guardar instantes en UTC y la zona del calendario.
- Reserva temporal con caducidad configurable (propuesta: 15 min, a validar con los tiempos de la pasarela).
- Impedir solapamientos por recurso con control transaccional en base de datos; no depender solo de Redis o de la interfaz.

### 9.2 Flujo

```mermaid
flowchart TD
  A[Elegir asesoría] --> B[Consultar horarios libres]
  B --> C[Seleccionar fecha y hora]
  C --> D[Servidor bloquea horario temporalmente]
  D --> E[Completar datos y pagar]
  E --> F{Pago verificado dentro de ventana}
  F -->|Sí| G[Confirmar reserva]
  F -->|No| H[Expirar o cancelar bloqueo]
  G --> I[Correo y datos de conexión]
  I --> J[Recordatorio y sesión]
  H --> K[Elegir otro horario]
```

Si el pago se confirma después de expirar el bloqueo, no confirmar automáticamente un horario reasignado. Registrar caso de conciliación y ofrecer recuperación o devolución según procedimiento aprobado. Confirmar la reserva y registrar el pago de forma consistente, con eventos posteriores reintentables.

Estados: HELD, PENDING_PAYMENT, CONFIRMED, COMPLETED, CANCELLED, EXPIRED, NO_SHOW. Los cambios de horario deben conservar historial y comprobar disponibilidad de forma atómica.

Para el MVP, el administrador puede registrar un enlace de videollamada y enviarlo al cliente confirmado; generación automática mediante Google Meet u otro proveedor queda como integración posterior. No exponer enlaces de sesión a clientes ajenos.

Las reglas de reagendamiento, cancelación, no-show y devoluciones están pendientes de aprobación. El texto de visas preservará el aviso de que la asesoría no garantiza aprobación.

### 9.3 Carrito de servicios

Decisión propuesta para simplificar el MVP: checkout de asesorías separado del carrito de guías, aunque ambos generen pedidos con el mismo motor. Evitar compras mixtas hasta definir la reserva simultánea de horarios, vencimientos y pagos parciales. No duplicar el catálogo ni crear un checkout comercial completamente independiente.

## 10. Modelo de datos de referencia

Este es un modelo lógico para diseñar la primera migración, no un esquema definitivo de producción.

| Entidad | Campos y relaciones esenciales |
|---|---|
| Tenant | id, name, status, settings |
| Site | id, tenant_id, name, slug, locale, timezone, theme_id |
| Domain | site_id, hostname, verified_at, status |
| User | id, email, auth identity, status |
| Membership / Role / Permission | user_id, tenant_id, role, permissions |
| Theme | site_id, tokens, revision |
| Page | site_id, slug, title, published_revision_id |
| PageRevision | page_id, version, schema_version, blocks_json, author, timestamps |
| Menu | site_id, items, revision |
| MediaAsset | tenant_id, site_id, object_key, mime, dimensions, alt, access_type, checksum |
| Store | site_id, currency, locale, timezone, commercial_settings |
| Category | store_id, parent_id, slug, name, display_order |
| Product | store_id, sku, slug, type, state, current_price_minor, currency, data |
| ProductCategory | product_id, category_id |
| ProductRecommendation | product_id, recommended_product_id, position |
| DigitalFile | product_id, object_key, version, checksum, status |
| Customer | tenant_id, contact, preferences, privacy metadata |
| Cart / CartLine | store_id, session_id, product_id, quantity, expiry |
| Coupon / CouponRedemption | store_id, code, rules, order_id, limits |
| Order / OrderLine | store_id, customer_id, monetary snapshots, state, tax, totals |
| PaymentAttempt | order_id, provider, external_ref, amount_minor, currency, state |
| PaymentEvent | provider/account, event_id, verified_at, event hash, processing state |
| Refund | payment_id, amount_minor, reason, provider_ref, state |
| DownloadGrant | order_line_id, digital_file_id, token_hash, expiry, limits, state |
| DownloadEvent | grant_id, timestamp, result |
| Resource | store_id, name, timezone, capacity |
| ServiceConfig | product_id, resource_id, duration, buffers, booking rules |
| AvailabilityRule / Exception | resource_id, local schedule, date range |
| Booking | resource_id, service_id, order_line_id, start/end, buffer, state, expires_at |
| Notification | tenant_id, type, reference, status, retries, timestamps |
| Integration | tenant_id, provider, non-secret config, secret reference |
| OutboxEvent | tenant_id, type, aggregate_id, payload, processing state |
| AuditLog | tenant_id, actor_id, action, resource, timestamp, sanitized details |

Usar claves foráneas y restricciones únicas contemplando el ámbito de los datos. Un identificador válido de otro tenant no debe permitir su lectura ni su asociación. Para capacidad uno, diseñar una restricción de exclusión sobre intervalos de reservas activas o mecanismo transaccional equivalente; probar concurrencia real. Mantener contabilidad de eventos e importes sin exponer secretos o PII innecesaria en logs.

## 11. Contratos API y frontends

Propuesta inicial: REST versionada, documentación OpenAPI generada y contratos tipados compartidos. Los siguientes paths son ejemplos; no se asume que existan.

| Método y ruta lógica | Uso |
|---|---|
| GET /v1/storefront/site | Configuración pública y tema |
| GET /v1/storefront/pages/:slug | Revisión publicada de página |
| GET /v1/storefront/products | Catálogo y filtros |
| GET /v1/storefront/products/:slug | Detalle y recomendaciones |
| POST /v1/storefront/carts | Crear sesión de carrito |
| POST /v1/storefront/carts/:id/items | Añadir/actualizar productos con validación |
| POST /v1/storefront/checkout | Crear pedido validado |
| GET /v1/storefront/orders/:publicRef | Estado autorizado para comprador |
| GET /v1/storefront/services/:id/availability | Horarios libres |
| POST /v1/storefront/bookings/holds | Bloqueo temporal validado |
| POST /v1/storefront/payments/:orderRef/start | Iniciar pago autorizado |
| POST /v1/webhooks/payments/:provider | Recibir y verificar eventos de pago |
| GET /v1/downloads/:token | Redimir permiso de descarga |
| GET/POST/PATCH /v1/admin/pages | Administración y borradores |
| POST /v1/admin/pages/:id/publish | Publicación explícita |
| GET/POST/PATCH /v1/admin/products | Administración del catálogo |
| GET /v1/admin/orders | Pedidos y filtros autorizados |
| GET/POST /v1/admin/bookings | Consultar/gestionar reservas |

Las rutas del storefront no incluyen importes internos, secretos ni datos de otros clientes. Los endpoints de pedido, carrito, reserva, descarga y pago exigen prueba de pertenencia a la sesión/comprador; no son de acceso público irrestricto. Rate limits en autenticación, checkout, disponibilidad, búsqueda y descargas. Mutaciones sensibles con idempotencia, validaciones y mensajes de error no reveladores.

Eventos internos sugeridos: page.published, product.updated, order.created, payment.approved, order.fulfilled, booking.confirmed, booking.cancelled, download.granted. Usar patrón outbox para publicación posterior al commit, reintentos y consumidores idempotentes. Webhooks externos autenticados y con registros de entrega.

## 12. Seguridad, operación y datos

Requisitos a implementar y verificar, no controles ya existentes:
- TLS, sesiones seguras, MFA para administradores sensibles, revocación, recuperación de cuenta.
- Autorización declarativa y por objeto en todas las acciones; pruebas negativas entre tenants.
- Protección contra inyección, XSS, CSRF cuando aplique, fuerza bruta y abuso de subida de archivos.
- Validar MIME real, extensión, tamaño y destino de archivos; generar nombres no controlados por usuario. Limitar procesamiento de imágenes y URLs remotas.
- Secretos únicamente en infraestructura/gestor de secretos y referencias; no incluirlos en respuestas, logs ni archivos públicos.
- Limitar datos de clientes; política de retención y eliminación/exportación a definir con responsables. No recolectar documentos migratorios o pasaportes en el MVP.
- Backups automatizados cifrados y externos al VPS del mismo entorno; incluir PostgreSQL y objetos, probar restauración antes de producción.
- Metas preliminares de recuperación para validar: RPO 24 h y RTO 8 h; evaluar mayor frecuencia para órdenes/pagos según riesgo.
- Observabilidad: logs estructurados sin PII innecesaria, métricas de API, cola, pagos, correos, estado del almacenamiento y disponibilidad.
- CI: lint, typecheck, unitarias, integraciones, migraciones, pruebas E2E y revisión de dependencias. Despliegues con rollback compatible con migraciones.
- No aceptar pagos reales en staging. Separar datos de prueba, credenciales y dominios.
- Antes de producción, revisión de seguridad y cumplimiento por responsables; adaptar textos legales aprobados al flujo efectivo si corresponde.

## 13. Integración de Pao Barzallo sin rediseño

1. Inventariar las secciones, componentes y rutas React actuales, estado del checkout, reservas y datos estáticos.
2. Crear tenant piloto y site de Pao. Importar contenido y recursos aprobados de manera controlada.
3. Crear adaptador de bloques usando componentes ya diseñados. Preservar identidad: vino, crema, amarillo mantequilla ajustado y tipografías existentes; importar colores reales del proyecto, no reemplazarlos por aproximaciones.
4. Mantener orden Inicio / Sobre mí / Asesorías / Shop / Contacto; preservar fotografías, responsive, animaciones y textos aprobados.
5. Hero Agenda ya → asesorías de landing. Tarjeta de visas Ver opciones → Shop con filtro Visas activo; no redirigir a asesorías desde Shop.
6. Shop actualizado por categoría sin remonte del encabezado; catálogo y precios desde API.
7. Migrar fichas, galerías y relaciones de recomendaciones de cada guía.
8. Conectar carrito de guías, pagos y descargas en staging; después calendario y reservas.
9. Comparar capturas desktop/móvil antes/después y realizar pruebas E2E. Mantener fallback controlado durante transición hasta validar contenido publicado; no usar precios de fallback para transacciones.
10. Capacitar a Paola y personal autorizado; publicar tras checklist de lanzamiento, confirmación de precios y pasarela.

No eliminar ni sustituir la implementación actual antes de verificar el reemplazo funcional. La API pública debe respetar las rutas existentes del frontend.

### 13.1 Estado de avance — Fase 3 (Hero)

- Pasos 1–4 ejecutados en entorno local/pruebas: inventario en
  `docs/INVENTARIO_PAO_BARZALLO.md`, tenant/site Pao con seed importado, Hero
  conectado al Storefront conservando el `DemoHero` real y el orden de secciones.
- Hero editable sin rediseño: título, descripción, imagen escritorio/móvil,
  encuadre, estrella decorativa, CTA/destino, fondo, degradado y visibilidad.
- Flujo verificado: borrador no público → publicación visible sin recompilar →
  restauración y nueva publicación; evidencias en `docs/evidence/` y detalle en
  `docs/VALIDACION_CMS_HERO_PAO.md` e `docs/INTEGRACION_STOREFRONT_PAO.md`.
- Restricción vigente: solo Hero conectado; demás secciones, catálogo, carrito,
  pagos, reservas y producción permanecen sin cambios.
- **Fase 3.1 (flujo editorial)**: publicación directa desde el editor con
  guardado automático transaccional, modal de confirmación reutilizado,
  reutilización de borradores sin duplicar revisiones, idempotencia, conflicto
  de versiones, estados visibles y manejo de errores. Validado en Docker/API/UI;
  detalle en `docs/PUBLICACION_DIRECTA_CMS.md`.
- **Fase 3.2 (vista previa fiel)**: arquitectura genérica de renderers por sitio,
  viewports virtuales 1440×900 / 768×1024 / 390×844 con overrides por renderer,
  escala fit, zoom/ajuste/ampliado, paneles contraíbles, selección por clic y
  protocolo `postMessage` sin recargas. Paridad visual pública/preview verificada
  en escritorio, tablet y móvil; detalle en `docs/PREVIEW_EDITOR_CMS.md`.

## 14. Backlog y orden de construcción

| ID | Entrega | Dependencia | Criterio de aceptación | Prioridad |
|---|---|---|---|---|
| UC-01 | Inventario del frontend piloto y arquitectura registrada | — | Rutas, componentes, datos y riesgos documentados | P0 |
| UC-02 | Monorepo, Docker de desarrollo, CI y PostgreSQL | UC-01 | Arranque reproducible, migración inicial y healthchecks | P0 |
| UC-03 | Tenants, usuarios, membresías y autorización | UC-02 | Dos clientes aislados, accesos denegados registrados | P0 |
| UC-04 | Biblioteca de imágenes/archivos y permisos | UC-03 | Subida válida, lectura pública/privada correcta, alt y recorte | P0 |
| UC-05 | CMS y registro de bloques, borradores y publicación | UC-03/04 | Editor Hero refleja cambios y publica solo a su sitio | P0 |
| UC-06 | SDK y conexión CMS con React piloto | UC-05 | Sitio actualizado sin nuevo build, diseño preservado | P0 |
| UC-07 | Catálogo y categorías | UC-03/04 | Alta/edición/archivo, precios tipados y relaciones | P0 |
| UC-08 | Catálogo dinámico y recomendaciones en piloto | UC-06/07 | Filtros estables, guías y visas con navegación correcta | P0 |
| UC-09 | Carrito, checkout, clientes, pedidos | UC-07 | Totales calculados en servidor y snapshots correctos | P0 |
| UC-10 | Pago sandbox con adaptador | UC-09 y proveedor elegido | Pago válido, rechazo, duplicado y monto incorrecto probados | P0 |
| UC-11 | PDFs privados, permisos y correo | UC-04/10 | Compra aprobada entrega enlace; no pagados no descargan | P0 |
| UC-12 | Calendario y configuración de servicios | UC-07 | Horarios y excepciones calculados correctamente | P0 |
| UC-13 | Bloqueo, confirmación y correo de reserva | UC-10/12 | Sin doble agenda y manejo de pago tardío | P0 |
| UC-14 | Pedidos, clientes, reservas y reportes | UC-09/11/13 | Operación administrativa y exportaciones autorizadas | P0 |
| UC-15 | Auditoría, respaldo y restauración, revisión operativa | Transversal | Restauración probada, logs, alertas y manual | P0 |
| UC-16 | Cupón básico y SEO editable | UC-05/09 | Cupón válido/inválido, metadatos publicados | P1 |
| UC-17 | UAT y producción piloto | UC-01 a UC-16 según alcance | Aprobación de cliente, pruebas, pasarela productiva | P0 |
| UC-18 | Mejoras multicliente y plan de segunda tienda | UC-17 | Alta de cliente sin cambios en Core | P1 |
| UC-19 | Kommo/n8n, productos físicos, automatización SaaS | UC-17 | Alcances definidos por módulo | P2 |

P0 = indispensable para piloto productivo; P1 = siguiente incremento (si no se acuerda incluir antes); P2 = evolución. La auditoría y seguridad comienzan en el primer sprint, no únicamente al final.

### 14.1 Hitos incrementales

- H1 — Base técnica e identidad: UC-01 a 03.
- H2 — CMS conectado: UC-04 a 06. Primera entrega útil: Pao modifica Hero e imágenes sin tocar código. **Estado:** UC-04 y UC-05 implementados y validados en Docker; UC-06 avanzado con Hero conectado en entorno local/pruebas (resto de secciones y SDK tipado pendientes).
- H3 — Catálogo dinámico: UC-07 a 08.
- H4 — Compra digital: UC-09 a 11. Demostración en sandbox.
- H5 — Reservas: UC-12 a 13.
- H6 — Operación y lanzamiento: UC-14 a 17.

La estimación anterior de conversación (31–55 días laborables para un desarrollador dedicado) es orientativa, no cronograma contractual. Reestimar después de H1, en particular integraciones, seguridad, pruebas y disponibilidad del equipo. Se pueden solapar trabajos independientes sin saltar dependencias.

## 15. Pruebas y criterios de aceptación

| Prueba | Resultado esperado |
|---|---|
| Editar texto e imagen del Hero | Preview inmediato, página pública sin cambios hasta publicar |
| Publicar revisión y restaurar | Solo revisión aprobada visible; historial conserva versión anterior |
| Ocultar o mover bloque | Diseño sin huecos, enlaces y navegación coherentes |
| Editar precio de guía | Nuevo carrito valida importe vigente; pedido antiguo conserva snapshot |
| Filtrar Shop | Solo cambia catálogo, Visas permanece dentro de Shop |
| Recomendación NYC/Eurotrip/Panamá | Tarjetas y rutas corresponden a relaciones configuradas |
| Pago aprobado | Registro consistente, entrega digital una sola vez |
| Webhook duplicado, inválido o importe distinto | No duplica cumplimiento ni aprueba pedido incorrectamente |
| Pago fallido/pendiente | No otorga descarga ni confirma cita |
| Descargar sin permiso o con token expirado | Acceso denegado |
| Dos usuarios reservan mismo horario simultáneamente | Solo un bloqueo/reserva válida para capacidad uno |
| Pago tardío de bloqueo vencido | No se confirma horario ocupado; caso de conciliación |
| Fallo de correo | Pedido intacto; reintento registrado |
| Acceso cruzado de tenants | Lectura, edición, referencias y descarga denegadas |
| Reinicio de contenedores | Datos, contenido y archivos persistentes |
| Restauración desde respaldo | Datos y archivos recuperados, integridad verificada |
| Vista móvil / tablet / desktop | No desbordamientos ni regresiones frente al diseño aprobado |
| Revisión de derechos/permisos | Editor no cambia pagos; operador no accede a datos ajenos |
| Lanzamiento | Pasarela y correo reales probados en operación autorizada, sin secretos expuestos |

## 16. Decisiones pendientes antes de ejecutar

| Decisión | Propuesta inicial | Responsable de confirmar |
|---|---|---|
| Nombre definitivo | UNYX Commerce | UNYX |
| Infraestructura y dominios | VPS existente, proxy y redes a inspeccionar | UNYX técnico |
| Motor comercial | Propio modular, con evaluación de motor abierto | UNYX técnico |
| Stack | NestJS/React/Postgres/Prisma/Redis/S3 | UNYX técnico |
| Pasarela | Una integración aprobada, elegir tras verificar API y contrato | UNYX + cliente |
| Precios/IVA/moneda | USD, valores de demo pendientes, impuestos configurables | Cliente/contabilidad |
| Visa: duración y precios | Sin definir | Paola |
| Horarios, buffers, ausencias | Calendario virtual, capacidad uno | Paola |
| Condiciones de devolución y reagenda | Definir antes de cobrar | Cliente y responsables |
| Archivos PDF definitivos | Privados, política de actualización por acordar | Paola |
| Correo remitente y proveedor | Dominio verificado y plantillas aprobadas | UNYX + cliente |
| Roles y permisos definitivos | Mínimo privilegio, soporte auditado | UNYX + cliente |
| Fecha de producción | Después de pruebas y aceptación | UNYX + cliente |

## 17. Primera acción técnica propuesta

Crear un repositorio nuevo para UNYX Commerce, separado del proyecto React de Pao. Entregar primero un entorno de desarrollo, no instalar aún en producción:

1. Inspeccionar infraestructura existente y frontend piloto (solo lectura inicialmente).
2. Crear ADRs de arquitectura, tenancy y persistencia comercial.
3. Generar estructura base del monorepo y Docker Compose de desarrollo.
4. Crear migraciones y tests de identidad/aislamiento.
5. Construir login, selector de cliente y navegación administrativa.
6. Implementar editor de Hero con campos reales, revisiones y vista previa.
7. Conectar ese primer bloque al frontend Pao a través de API de contenido.
8. Validar que el diseño actual no cambia y que editar contenido no exige redespliegue.

**Resultado esperado del primer incremento:** una plataforma autónoma donde UNYX pueda crear el sitio piloto y Paola, con permisos limitados, pueda modificar y publicar su Hero real desde el administrador. A partir de este núcleo se incorporarán el catálogo y la operación comercial.

---

### Control de versiones

| Versión | Fecha | Cambios |
|---|---|---|
| 0.1 | 2026-12-20 | Propuesta inicial: visión, alcance, arquitectura, ventanas, CMS, datos, flujos, backlog y criterios de aceptación |
| 0.2 | 2026-12-20 | Fase 3: contrato Hero ampliado (`decorativeStar`, fondo/degradado), caché ETag y fallback del Storefront, vista previa con renderer real de Pao, integración Hero local y estado de avance UC-06 |
| 0.3 | 2026-12-21 | Fase 3.1: publicación directa transaccional desde el editor, guardado automático de cambios locales, idempotencia, conflictos de versión, estados y errores del editor |
| 0.4 | 2026-12-21 | Fase 3.2: vista previa fiel con viewports virtuales por dispositivo, escala proporcional, zoom, vista ampliada, paneles contraíbles y protocolo postMessage genérico |
| 0.5 | 2026-12-21 | Fase 4: landing completa de Pao Barzallo en CMS (6 secciones), header/footer/SEO globales versionados, páginas legales/editoriales, tema con publicación explícita, importación idempotente con respaldo |
| 0.6 | 2026-12-21 | Fase 5: catálogo comercial multicliente (productos digitales/físicos/servicios/reservables, categorías, archivos privados, API admin y Storefront, integración Pao) |
| 0.7 | 2026-12-21 | Fase 5.1: consolidación — ProductSelector reutilizable e integración CMS, referencias productId estables, auditoría publishedData/transacciones, contrato de oferta, protección de archivos privados, estados de catálogo y pruebas |
| 0.8 | 2026-12-21 | Fase 6: clientes, carrito backend persistente, checkout, pedidos con snapshot histórico, idempotencia, administración de clientes/pedidos e integración Pao |
| 0.9 | 2026-12-21 | Fase 7A: motor centralizado de pagos con adaptadores, Sandbox local, webhooks firmados, conciliación, outbox PAYMENT_CONFIRMED, administración de pagos y aislamiento multicliente |
| 0.10 | 2026-12-21 | Fase 7B: entrega digital con grants/tokens/descargas versionadas, worker outbox/notificaciones, SMTP Mailpit, plantillas versionadas, verificación/reset de cuentas y portal del comprador Pao |
| 0.11 | 2026-12-30 | Fase 8: motor de reservas genérico con servicios, recursos, disponibilidad por zonas horarias IANA, bloqueos temporales, exclusión de solapamientos en PostgreSQL, integración con pedidos/pagos/outbox/notificaciones, calendario administrativo, reprogramación/cancelación, ICS, reuniones manuales, portal Mis asesorías y conexión Pao. Fase 7C permanece pendiente |
| 0.12 | 2026-12-30 | Fase 8.1: auditoría integral y corrección de hallazgos; exclusión unificada Booking/BookingHold; consolidación CMS con preview por página, componentes reales, ETag/caché y restauración; asistente de configuración por cliente/sitio basado en datos reales; diagnóstico de worker y reintentos seguros; endurecimiento de audiencia JWT y sesiones de comprador; aislamiento multicliente verificado; preparación Docker/VPS con Traefik y entornos separados; scripts de respaldo/verificación/restauración con prueba aislada; E2E A–F |
| 0.13 | 2026-12-30 | Fase 9A: auditoría de infraestructura; separación formal development/staging/production; dominios y Traefik (ADMIN_DOMAIN/API_DOMAIN/STOREFRONT_DOMAIN); almacenamiento abstraído local/S3-compatible/UNYX futuro con públicos/privados separados; observabilidad con request-id, logs redactados, health/ready, heartbeat worker y panel diagnóstico superadmin; preparación Datafast sin integración no confirmada; scripts de respaldo/restauración reforzados; validación Docker/VPS bloqueada por ausencia de Docker y documentada |
| 0.14 | 2026-12-30 | Fase 9A.1: diagnóstico Docker/WSL/daemon (bloqueo documentado, sin reinstalar); integración UNYX Storage según contrato real S08 (adaptador multipart/idempotencia/checksums/stats/private PDF); configuración y credenciales cifradas por tenant/sitio (`StorageConfiguration`, `StorageObject`); panel Almacenamiento con permisos; migración dry-run/run/rollback sin borrar originales; pruebas con mock contractual y pendientes reales de host Docker + proyecto UNYX Storage de pruebas |
| 0.15 | 2026-12-31 | Preparación de despliegue VPS: nomenclatura definitiva dev/prod, compose con red Traefik externa y prefijos por instancia, scripts preflight/install/update/backup/secrets, bootstrap seguro de SUPER_ADMIN sin contraseñas por defecto, seed sin usuarios fuera de desarrollo, plantillas Pao dev/prod, documentación de despliegue/instalación/validación real. Sin despliegue ni cambios en VPS/DNS/Traefik; validación Docker real pendiente de autorización |
| 0.16 | 2026-12-31 | Fase 9A.2: correcciones derivadas del despliegue real (CORS_ORIGIN en worker, lectura segura de ENV, runtime sin pnpm/Corepack, bootstrap/reset seguros con verificación bcrypt, `sessionVersion`, auditoría, instalador reanudable y `migrate.sh` controlado) |
| 0.17 | 2026-12-31 | Fase 9B: gestión de clientes y aprovisionamiento multitenant (clientes/sitios/módulos/administradores/credenciales Storefront, auditoría, UI y flujo limpio sin seed) |
| 0.18 | 2027-01-01 | Fase 9B.1: automatización definitiva del despliegue con `deploy.sh` raíz (`git pull && bash deploy.sh`), respaldo atómico verificado, migraciones Prisma pendientes correctamente clasificadas, preservación de imágenes/Compose, rollback seguro por etapa, idempotencia, logs y comandos `--check`/`--status`/`--help`; 26/26 pruebas simuladas |
| 0.19 | 2027-01-01 | Fase 9B.2: FIX-01 a FIX-11 — Content-Type real y metadatos de multimedia optimizada; slugs reutilizables; selector/creación rápida de categorías; eliminación segura `StorageDeletionJob` y reconciliación dry-run; política digital real (límites/expiración/descarga admin); causa raíz PDF 8 MB y límites por sitio multimedia 15 MB/PDF 100 MB; progreso/cancelación/reintentos; timeouts separados y errores con correlación; migración de límites/deletion jobs; 28 casos unitarios nuevos backend + 6 frontend |
| 0.20 | 2027-01-01 | Fase 9B.3: consistencia determinista imagen/migraciones; `_migrations.sh` con inventarios SHA-256 repo/imagen/PostgreSQL y estados `CONSISTENT/PENDING_MIGRATIONS/IMAGE_MISMATCH/MIGRATION_FAILED/SCHEMA_INCONSISTENT/UNVERIFIED`; tag objetivo no sobrescribible por `.env`; validación A=B antes y A=B=C después de migrar; no-op solo con esquema consistente y reconciliación automática con respaldo si el commit registrado tiene migraciones pendientes; diagnóstico solo lectura en `--check`/`--status`; 38/38 pruebas de despliegue/migración (12 nuevas) |
| 0.21 | 2026-01-02 | Fase 9B.4: descarga administrativa autenticada con Blob/progreso y streaming integrado local/UNYX/S3 a temporal con SHA-256; headers privados y Content-Disposition RFC 5987; eliminación de JWT de sesión en URLs; rechazo de tokens en query, Bearer estricto y audiencia admin; redacción de credenciales en logs backend y Nginx `unyx_safe` sin Referer; revisión de entrega digital y aislamiento multitenant; sin migraciones; 37 tests backend nuevos + 6 frontend |
| 0.22 | 2026-01-02 | Fase 10A.2: UNYX Storefront BFF reusable (Fastify/TS) en Pao con `x-storefront-key` server-side, allowlist de rutas, `/health`/`/ready` real, catálogo/CMS/categorías/detalle/relacionados, precios enteros y `offer` del servidor; frontend Pao same-origin `/api/storefront`, sin fallbacks silenciosos en Commerce, modo demo explícito, rutas staging `/` Pao y `/demo` redirect; Docker/Nginx staging independientes; 26 pruebas BFF + 23 frontend; incidencias Commerce verificadas (categoría admin vs público) |
| 0.23 | 2026-01-02 | Fase 10A consolidada: MVP comercial Pao — BFF sesiones/cookies/CSRF + carrito/checkout/pagos Sandbox/cuenta/descargas streaming/reservas; frontend sin tokens en storage/URL; INC-03/09/10/12/14/17; compra digital y reservas reutilizando Commerce; plantillas Pao; infra DEV/PROD independiente y scripts deploy-staging/deploy-production con rollback; documentación go-live; 34 BFF + 57 Pao tests + nuevas pruebas Commerce |
| 0.24 | 2026-01-02 | Fase 10B rectificada: arquitectura definitiva Headless Commerce con repositorios independientes; Pao normalizado en `pao-barzallo` (frontend raíz + `server/`), mejoras de deploy recuperadas, Commerce limpiado selectivamente (sin Storefronts/BFF/CLI/manifiesto centrales), INC-18 completado y documentado; validaciones locales Pao y Commerce |
| 0.27 | 2026-01-02 | Fase 10D.1: fuente única tributaria (corrige IVA incluido duplicado/TAX_CONFIG_INVALID), resolución de imágenes comerciales en BFF + 404 `/api/` en Nginx, allowlist de errores funcionales BFF, consistencia visual/metadata/preload, Shop dinámico sin `/pages/shop`, dedupe de carrito inicial; strings 999+130 incluido/exclusivo y pruebas integración 11/11 |
| 0.26 | 2026-01-02 | Fase 10D: Datafast multitenant en motor de pagos; CheckoutSession/Payment previos al pedido; pedido único solo tras pago confirmado server-side; idempotencia/recuperación/outbox; admin Datafast y pagos sin pedido; Pao widget oficial/estados/reintento/activación/descargas; correcciones carrito/tributos/textos; auditoría Luxviajes read-only y contrato Datafast; pruebas mocks (sin Sandbox real ni DB local) |
| 0.25 | 2026-01-02 | Fase 10C: CORP cross-origin restringido a multimedia pública (INC-16); DEV noindex independiente del CMS/robots/sin sitemap y PROD SEO canónico www (INC-20); contrato identidad/menús (INC-21); reintentos TLS 180s + reconciliación atómica de estado (INC-19/22); Shop robusto y página CMS opcional con errores visibles (INC-23/24); **INC-25** carrito invitado 403 por Nginx `limit_except GET` corregido con allowlist de métodos BFF, X-Forwarded-Proto preservado de Traefik, timeouts 300s de descarga, carrito anónimo en POST directo, UX de confirmación/badge/errores y pruebas de integración Nginx-config+BFF; INC-18 cerrada en VPS |

Este documento sirve como base viva para el desarrollo. Las decisiones abiertas se convertirán en acuerdos explícitos y cambios versionados; los ejemplos de rutas, datos e infraestructura no representan servicios ya implementados.

## 18. Estado Fase 8 — Servicios, Disponibilidad, Calendario y Reservas

Implementado en backend, panel administrativo y frontend Pao:

- **Modelo:** `BookingService`, `BookingResource`, `BookingResourceAssignment`, `AvailabilitySchedule`, `AvailabilityRule`, `AvailabilityException`, `Booking`, `BookingHold`, `BookingStatusHistory`, `BookingEvent`, `BookingQuestion`, `BookingAnswer`, `BookingReminder`, con aislamiento por tenant/sitio y relación 1:1 con productos `BOOKABLE_SERVICE`.
- **Administración:** Servicios (configuración operativa y completitud; datos comerciales solo desde Productos), Disponibilidad (recursos, horarios, reglas múltiples, excepciones/vacaciones/bloqueos/horarios especiales) y Calendario (mensual, semanal, diaria, agenda; filtros y detalle con acciones autorizadas).
- **Disponibilidad:** motor puro con buffers, anticipación, horizonte, excepciones, rejilla, recursos compartidos y zonas horarias IANA/UTC; pruebas de DST, límites de día y otras zonas.
- **Concurrencia:** restricciones `EXCLUDE USING gist` en PostgreSQL sobre ocupación efectiva por recurso para reservas y holds; reprogramación transaccional; pruebas con PostgreSQL real.
- **Comercio/pagos:** checkout de reserva independiente que reutiliza `Order`, `OrderItem`, impuestos, motor de pagos, `PAYMENT_CONFIRMED`, outbox y worker. Confirmación solo tras verificar pedido, pago, importe/moneda, entorno, incidencias y disponibilidad; gestión explícita de pagos tardíos/conflictos con `PENDING_RESOLUTION` y conciliación.
- **Estados:** `PENDING_PAYMENT`, `CONFIRMED`, `RESCHEDULED`, `COMPLETED`, `CANCELLED`, `EXPIRED`, `NO_SHOW`, `PENDING_RESOLUTION`; el cumplimiento del pedido se actualiza al completar el servicio, no al recibir el pago.
- **Notificaciones/reuniones/ICS:** plantillas y eventos de reservas, recordatorios configurables con cancelación/reprogramación, enlace manual autorizado con arquitectura de proveedores futura, invitación `.ics` exportable (sin sincronización bidireccional).
- **Pao Barzallo:** botones “Agenda ya” conectados al flujo real, portal Mis asesorías con reservas reales, reprogramación/cancelación/ICS/enlace, Mi perfil conectado a API real con cambio de contraseña; servicios incompletos (visas/precio o impuesto pendiente) no generan reservas.
- **Datos de desarrollo:** horarios, políticas y recordatorios de prueba están marcados explícitamente; servicio/producto ficticio “Asesoría de prueba (desarrollo)” oculto de la landing.
- **Limitaciones:** capacidad 1, una asesoría por pedido, sin carritos mixtos, sin pasarela real (Fase 7C), sin proveedores externos de reunión, sin calendarios bidireccionales, sin reembolsos automáticos, sin expedientes migratorios. Documentación detallada en `docs/BOOKINGS_ARQUITECTURA_Y_API.md`, `docs/BOOKINGS_SERVICIOS_Y_RECURSOS.md`, `docs/BOOKINGS_DISPONIBILIDAD_Y_CONCURRENCIA.md`, `docs/BOOKINGS_PAGOS_Y_NOTIFICACIONES.md` y `docs/VALIDACION_RESERVAS_PAO.md`.

## 19. Estado Fase 8.1 — Consolidación, seguridad y preparación para producción

**Fecha:** 2026-12-30. Detalle completo en `docs/AUDITORIA_INTEGRAL_UNYX_COMMERCE.md`, `docs/GUIA_CONFIGURACION_CLIENTES.md`, `docs/SEGURIDAD_Y_AISLAMIENTO.md`, `docs/DESPLIEGUE_DOCKER_VPS.md`, `docs/BACKUP_Y_RECUPERACION.md` y `docs/VALIDACION_INTEGRAL_FASE8_1.md`.

- **Concurrencia unificada:** nueva tabla `BookingOccupancy` con restricción `EXCLUDE USING gist` y triggers de sincronización para `Booking` y `BookingHold`. Impide solapamientos entre hold y reserva confirmada, reprogramación y nueva reserva, creación administrativa y pública, y carrera expiración/pago. Migraciones `20261230203714_phase8_1_unified_occupancy` y `20261230210000_phase8_1_occupancy_cascade`.
- **CMS consolidado:** la vista previa recibe página (slug/título/tipo) y renderiza componentes reales de Pao para landing, páginas internas (`sobre-mi`, `shop`, `asesorias`) y documentos legales; los textos internos estáticos fueron reemplazados por contenido CMS con fallback; ETag/caché local para páginas internas y legales; editor y listado identifican landing vs página interna; editor envía cambios antes de guardar; historial/restauración verificados en E2E.
- **Asistente de configuración:** endpoint `/api/v1/admin/setup/checklist` y página `/configuracion-inicial` con 17 controles calculados en tiempo real desde la base, estados Completado/Pendiente/Requiere atención/No aplica, detección de modelo de negocio (digital, físico, servicios, reservas, mixto) y enlaces a cada módulo.
- **Diagnóstico de worker:** endpoints `/api/v1/admin/system/worker-diagnostics` y `/worker/retry`; pestaña Diagnóstico del worker en Notificaciones con conteos, leases vencidos, fallos redactados, correos enmascarados y reintento seguro solo de trabajos FAILED propios (no UNCERTAIN).
- **Seguridad:** audiencia JWT `admin` obligatoria en API administrativa; tokens de comprador validan cuenta ACTIVA y `sessionVersion`; scopes de notificaciones corregidos con `resolveSiteScope` (403 cross-site); flujo E2E de aislamiento multicliente cubre páginas, productos, pedidos, archivos, reservas, configuraciones y tokens; secretos redactados en diagnóstico.
- **Pao Barzallo:** flujo digital completado (checkout → pago Sandbox → entrega → correo → descarga segura y Mis descargas); pedidos y detalle reales; se eliminaron páginas demo duplicadas y textos de demostración; se corrigió la carrera de “Comprar ahora” esperando la confirmación del carrito; se ocultan productos `devTest` de la landing/catálogo salvo `?devTest=1`.
- **Docker/VPS:** `docker-compose.yml` orientado a producción con PostgreSQL sin puertos publicados, sin Mailpit, healthchecks, límites de recursos, logs rotados, redes separadas y labels Traefik; `docker-compose.dev.yml` agrega Mailpit, Sandbox y puerto local; ejemplos `.env.development.example`, `.env.staging.example`, `.env.production.example`; validación estricta de secretos en producción; backend no-root; cabeceras de seguridad y caché en nginx.
- **Respaldos:** `backup-full.sh` (pg_dump + multimedia + archivos privados + SHA-256 + manifiesto + retención), `verify-backup.sh`, `restore-backup.sh` en contenedor aislado sin red/puertos, `migrate.sh` con confirmación y respaldo previo; prueba local de restauración lógica en base temporal independiente (63 tablas) sin alterar la base principal.
- **Limitaciones pendientes:** validación con Docker real (`docker compose config`, build/up, restauración con pg_dump) no ejecutada en esta máquina por ausencia de Docker; Fase 7C pasarela real; SMTP productivo real; proveedores externos de reunión; calendarios bidireccionales; reembolsos automáticos; capacidad >1; carritos mixtos; datos comerciales reales de Pao (impuestos/precios/visas) pendientes de confirmación. **No declarar producción lista mientras estas validaciones críticas sigan pendientes.**

## 20. Estado Fase 9A — Infraestructura, contenedores y staging

**Fecha:** 2026-12-30. Detalle en `docs/INFRAESTRUCTURA_UNYX_COMMERCE.md`, `docs/DESPLIEGUE_STAGING.md`, `docs/CONFIGURACION_TRAEFIK.md`, `docs/ALMACENAMIENTO_Y_STORAGE_PROVIDERS.md`, `docs/MONITOREO_Y_OBSERVABILIDAD.md` y `docs/VALIDACION_DOCKER_FASE9A.md`.

- **Docker:** `docker-compose.yml` orientado a staging/producción (frontend, backend, worker, PostgreSQL privado sin puertos, sin Mailpit, healthchecks, límites, logs, redes y labels Traefik); `docker-compose.dev.yml` solo desarrollo (Mailpit, PostgreSQL/Mailpit en loopback, Sandbox). Backend no-root y nginx con cabeceras/caché. **Validación Docker real NO ejecutada en esta máquina (Docker no instalado); bloqueo documentado con comandos para host compatible.**
- **Entornos:** `.env.development.example`, `.env.staging.example`, `.env.production.example` con variables `APP_ENV`, dominios `ADMIN_DOMAIN`/`API_DOMAIN`/`STOREFRONT_DOMAIN`, `STOREFRONT_ALLOWED_ORIGINS`, storage y Sandbox/Mailpit restringidos. Producción no desplegada; staging no desplegado; DNS/Traefik no modificados.
- **Traefik:** routers `unyx-commerce-admin` y `unyx-commerce-api` sobre red `unyx-commerce-front`, reutilizando Traefik existente; verificación previa de colisiones y rollback documentados.
- **Almacenamiento:** abstracción `StorageProvider`; local persistente y S3-compatible con SigV4 nativo probado con servidor simulado; UNYX Storage declarado como futuro sin asumir contrato (stub 503). Públicos en `/api/uploads/...` vía storage; privados sin URL pública, conservando grants/tokens/límites/auditoría. Migración real a S3/UNYX no ejecutada.
- **Observabilidad:** logs Pino estructurados con `x-request-id` y redacción de Authorization/cookies/secretos; `/api/health` y `/api/health/ready` (DB+storage); migración `WorkerHeartbeat`; endpoints superadmin `/api/v1/admin/system/overview` y retry global; panel `/sistema/diagnostico` exclusivo SUPER_ADMIN con alertas de DB/storage/worker/colas/incidencias de pago/errores de entrega digital/reservas pendientes; diagnósticos de sitio restringidos a superadmin.
- **Datafast:** preparación existente (webhook HTTPS, cuerpo original preservado con `verify` de `express.json`, firma, hash, eventos idempotentes, conciliación, Sandbox/Producción separados); sin implementar endpoints/firmas no confirmados.
- **Backups:** scripts full/verify/restore aislado/migración controlada reforzados; prueba local de restauración aislada sobre **64 tablas** con base temporal eliminada y base principal intacta. Validación `pg_dump/pg_restore` en Docker pendiente.
- **Validación local:** pruebas backend ampliadas (storage, health, observabilidad) y E2E de regresión A/B/C repetidos con éxito (CMS página interna, compra digital Sandbox + PDF seguro, reserva Sandbox + ICS). Captura del panel superadmin en `docs/evidence/phase9a/`.
- **Pendientes:** validación Docker/VPS real, despliegue staging autorizado, DNS/TLS, Fase 7C/Datafast, SMTP real, credenciales S3 si se aprueba, y repetir aceptación completa en contenedores. No declarar producción lista.

## 21. Estado Fase 9A.1 — Validación real de infraestructura e integración UNYX Storage

**Fecha:** 2026-12-30. Detalle en `docs/INTEGRACION_UNYX_STORAGE.md`, `docs/STORAGE_MULTITENANT.md`, `docs/MIGRACION_ARCHIVOS.md`, `docs/VALIDACION_DOCKER_FASE9A_1.md` y actualización de `docs/ALMACENAMIENTO_Y_STORAGE_PROVIDERS.md`.

- **Docker:** diagnóstico completo: ejecutable `docker` ausente, Docker Desktop/CLI no instalados, sin servicios/daemon/contexto, WSL2 no instalado y sin Podman/Rancher. **Validación Docker bloqueada y no aprobada**; se solicita host autorizado con Docker (Windows Docker Desktop+WSL2 o Linux/VPS de pruebas). No se reinstaló ni modificó el sistema; no se tocó VPS/DNS/Traefik/producción. No se sustituyó por pruebas locales.
- **UNYX Storage:** contrato real revisado en el repositorio local `unyx-storage` (S08): `X-API-Key` con proyecto derivado de la clave, `POST /api/v1/files` multipart (file/category/external_*/metadata, `Idempotency-Key`), descarga/thumbnail/signed-url/metadata/delete/stats, visibilidad `PRIVATE` en R2, tipos JPEG/PNG/WebP/PDF, categorías `catalog` (KEEP_ORIGINAL) y `general_document` (ORIGINAL_ONLY).
- **Adaptador UNYX Storage implementado** (`UnyxStorageProvider`) según contrato real, sin SDK externo: subida multipart, idempotencia, verificación `original_sha256`, descarga con representación original/primary, borrado, estadísticas normalizadas, validación de `project_id`, healthcheck y mapeo de errores seguro.
- **Multitenant:** modelos `StorageConfiguration` (por sitio, credenciales cifradas AES-256-GCM con `PAYMENT_ENCRYPTION_KEY`, `projectId/projectName`, última comprobación) y `StorageObject` (referencias por tenant/site/visibility/key, `remoteId`, checksum, lote de migración); migración `20261230230000_phase9a1_storage_multitenant`.
- **Públicos/privados:** medios públicos usan categoría `catalog` conservando original; privados por defecto locales al activar UNYX público; UNYX privado opt-in solo para PDF (`general_document`), conservando grants/tokens/límites/revocación/auditoría en UNYX Commerce; ZIP/Office/EPUB/TXT no soportados por el contrato actual permanecen en local/S3.
- **Panel Almacenamiento:** sección Configuración → Almacenamiento (`/configuracion/almacenamiento`) con proveedor público/privado, estado de conexión, proyecto, estadísticas/cuota/archivos, inventario, última comprobación, incidencias, botón Probar conexión; superadmin configura y migra; administrador de cliente solo vista/prueba sin credenciales. Capturas en `docs/evidence/phase9a1/`.
- **Migración:** inventario/dry-run con checksums y detección de duplicados; ejecución con reintentos idempotentes y verificación de integridad; rollback por lote que retira referencias migradas sin eliminar originales locales ni objetos remotos automáticamente. No se migraron archivos reales de Pao Barzallo; pruebas con archivos ficticios y mock contractual.
- **Validación:** pruebas backend **113/113** en 18 archivos (adaptador UNYX mock, integración multitenant/migración/permisos y suites previas); frontend 24/24; Pao 12/12; lint/type-check/build/prisma validate aprobados; restauración local aislada 66 tablas. Sin validación Docker real ni prueba contra UNYX Storage/R2 reales (pendiente de host autorizado y proyecto/API Key de pruebas).

## 22. Preparación de despliegue en VPS — nomenclatura definitiva (v0.15)

**Fecha:** 2026-12-31. Detalle en `docs/DESPLIEGUE_VPS_UNYX_COMMERCE.md`, `docs/INSTALACION_Y_ACTUALIZACIONES.md`, `docs/INTEGRACION_UNYX_STORAGE.md` y `docs/VALIDACION_DOCKER_REAL.md`.

- **Dominios definitivos:** desarrollo `https://dev.commerce.unyxsolutions.com` (panel) y `https://api.dev.commerce.unyxsolutions.com` (API); producción `https://commerce.unyxsolutions.com` y `https://api.commerce.unyxsolutions.com` (preparada, no activar). Actualizados Compose, Traefik, env examples, CORS/Storefront, scripts y documentos.
- **Compose/Traefik:** `name` y `INSTANCE_NAME` para aislamiento por entorno (`unyx-commerce` dev, `unyx-commerce-prod` prod); red externa Traefik `${TRAEFIK_NETWORK:-traefik}`; routers/middlewares exclusivos `${INSTANCE_NAME}-admin/api`; sin puertos host en staging/producción (solo Traefik); PostgreSQL/worker redes privadas; imágenes etiquetables para rollback; healthcheck worker basado en heartbeat; límites/logs configurables; frontend proxy interno `/api`.
- **Scripts:** `preflight-vps.sh` (solo lectura), `install-vps.sh` (idempotente: config, build, PostgreSQL, migraciones, bootstrap seguro, arranque, healthchecks, versión), `update-git.sh` (rama limpia, respaldo, pull ff-only, tag inmutable, build, migraciones, verificación, registro versión/rollback), `generate-env-secrets.sh` (secretos sin imprimirlos), backups conscientes de instancia. `migrate.sh` con respaldo/confirmación.
- **Bootstrap seguro:** CLI `apps/backend/src/cli/bootstrap-admin.ts` (`--confirm`, prompt oculto, lock PostgreSQL, mínimo 12 con mayúscula/minúscula/número, idempotente, no sobrescribe); seed sin usuarios/contraseñas por defecto fuera de `APP_ENV=development`; `RUN_CONTENT_SEED` solo staging/dev y nunca producción.
- **UNYX Storage:** se reutiliza el servicio desplegado; proyecto exclusivo de pruebas/API Key con scopes mínimos (previa autorización; aprobación antes de escribir si el bucket es productivo); credenciales cifradas por sitio desde el panel; sin API Keys en frontend.
- **Pao:** plantillas `.env.development.example`/`.env.production.example` en el repo Pao con API dev/prod, siteKey, preview CMS y orígenes; no se modificó demo actual ni su diseño; instancia Pao de pruebas pendiente de dominio autorizado.
- **Estado real:** no se dispone de acceso SSH/config en esta máquina; no se ejecutó inspección VPS, despliegue, DNS, Traefik, ni validación Docker real. Todo queda **preparado, esperando autorización** y host/proyecto de pruebas. No producción.

## 23. Fase 9A.2 — Correcciones derivadas del despliegue real (v0.16)

**Fecha:** 2026-12-31. Detalle en `docs/FASE9A_2_CORRECCIONES_DESPLIEGUE_REAL.md` y evidencia local en `docs/evidence/phase9a/validacion_fase9a2_20261231.md`.

- **Incidentes reales:** crash-loop del worker por `CORS_ORIGIN` ausente en producción; plantilla `.env.staging` incompatible con `source` Bash por `VITE_APP_NAME="UNYX Commerce (Dev)"`; Corepack/pnpm intentando descarga interactiva en runtime; bootstrap creaba SUPER_ADMIN pero login devolvía 401 `INVALID_CREDENTIALS` (causa raíz no confirmada, mitigada con confirmación/verificación bcrypt); cambios de contraseña no invalidaban tokens previos.
- **Compose:** ancla `x-app-env` compartida por backend y worker (incluye `CORS_ORIGIN` y todas las claves de `env.ts` excepto `PORT`/`WORKER_POLL_MS`); backend, worker, migraciones y healthchecks usan Node directo sin pnpm/Corepack en runtime; `COREPACK_ENABLE_DOWNLOAD_PROMPT=0` en build. Test automático audita el ancla.
- **CLIs administrativos:** bootstrap con `--check`/`--confirm`, política de contraseña 12–72 bytes (mayúscula/minúscula/número, sin control), TTY obligatoria, entrada oculta con confirmación, `StringDecoder` UTF-8, verificación bcrypt pre/post persistencia, compensación, advisory lock, auditoría sin secretos; nuevo `reset-admin-password --confirm` con roles permitidos, incremento de `sessionVersion`, auditoría y rechazo sin TTY. No se aceptan contraseñas por variables/argumentos. En VPS usar `docker compose run --rm --no-deps -it ...`.
- **Sesión/auditoría:** migración `20261231210000_phase9a2_admin_session_version_audit` con `users.sessionVersion` y `admin_audit_logs`; JWT incluye `sv`; `requireAuth` responde 401 si la versión no coincide.
- **Entorno/scripts:** `_env.sh` con lectura segura sin `source`/`eval`; `validate-env.sh` con validaciones por entorno sin imprimir secretos; `install-vps.sh` reanudable `[0/9]..[9/9]`, sin seed, bootstrap solo si no existe SUPER_ADMIN y con `-it`; `update-git.sh` con confirmaciones, árbol limpio, respaldo, pull ff-only, tag nuevo, migración controlada, healthchecks y rollback documentado; `migrate.sh` con respaldo/confirmación; `seed.sh` manual solo staging/desarrollo y bloqueado en producción; `backup-db.sh` delega en respaldo completo.
- **Documentación:** plantillas `.env.*` actualizadas sin `ADMIN_PASSWORD` y con comandos `-it`; guías de instalación/deployment y README actualizados; plantilla `VITE_APP_NAME` entre comillas para Bash/Compose. `validate-env.sh` falla intencionalmente mientras existan placeholders `CHANGE_THIS` en perfil VPS.
- **Validación local:** backend **120/120** en 20 archivos (incluye envTemplates, bootstrapAdmin, auth, storage, observabilidad, health, bookings integración); frontend 24/24; Pao 12/12; type-check backend/frontend, lint, build y `prisma validate` aprobados. Migración 9A.2 aplicada en PostgreSQL local.
- **Bloqueo vigente:** Docker no instalado en local y sin acceso autorizado al VPS; no se ejecutaron `docker compose config`, build, up, migraciones/healthchecks/persistencia/restauración en contenedores, ni pruebas Traefik/staging. `docker-compose.yml` del VPS fue editado manualmente y debe conciliarse antes de `git pull`; secuencia manual y rollback en `docs/FASE9A_2_CORRECCIONES_DESPLIEGUE_REAL.md`. No se declara producción lista.

## 24. Fase 9B — Gestión de clientes y aprovisionamiento multitenant (v0.17)

**Fecha:** 2026-12-31. Detalle en `docs/GESTION_CLIENTES_MULTITENANT.md`, `docs/APROVISIONAMIENTO_NUEVOS_CLIENTES.md`, `docs/VALIDACION_FASE9B.md` y evidencias `docs/evidence/phase9b/`.

- **Problema resuelto:** el panel no permitía crear/editar clientes ni sitios desde cero sin seed/DB manual; el asistente dependía de un cliente con sitio activo y el staging limpio tenía 0 clientes/0 sitios.
- **Migración `20261231233000_phase9b_multitenant_provisioning`:** campos comerciales/fiscales/locale en Tenant; `allowedOrigins`, `currency`, `environment`, `domain` único y `status SUSPENDED` en Site; `SiteModuleConfig`; `AdminAccessToken`; `StorefrontCredential`; ampliación de `AdminAuditLog` (`tenantId`, `siteId`, `actorUserId`). Compatibilidad con sitios existentes sin config explícita.
- **Backend de aprovisionamiento (solo SUPER_ADMIN):** clientes (alta/edición/estado con auditoría, sin eliminación física), sitios (slug/dominio únicos, orígenes, entorno, perfil/módulos), perfiles (`INFORMATIONAL`, `DIGITAL_STORE`, `PHYSICAL_STORE`, `SERVICES`, `BOOKINGS`, `MIXED`, `CUSTOM`), administradores (invitación con enlace manual de un solo uso, activación/desactivación, reset con invalidación de `sessionVersion`), credenciales Storefront (prefijo público, secreto una vez, hash SHA-256, `x-storefront-key`/Bearer, orígenes permitidos, rotación y revocación) y auditoría transaccional sin secretos.
- **Módulos aplicados en backend y frontend:** middleware administrativo y Storefront por módulo; validaciones por tipo de producto, entrega digital y catálogo; bloqueo de Storefront y escrituras por suspensión de cliente/sitio conservando historial; navegación/rutas/acciones ocultas o bloqueadas en frontend; checklist de 17 controles marca `NOT_APPLICABLE` según módulos y corrige el mensaje genérico CMS; estados vacíos **Crear primer cliente** / **Crear primer sitio**; actualización automática del selector superior.
- **UI:** `/clientes` con Nuevo cliente/editar/suspender/dashboard/gestionar/estado vacío; `/clientes/:tenantId/gestion` con sitios, módulos, almacenamiento (enlace a pantalla existente con sitio seleccionado), administradores y credenciales; `/activar-admin?token=...`; componentes UNYX Workspace, `ConfirmDialog`, responsive/claro-oscuro.
- **Validación local:** backend **125/125** en 22 archivos (nuevos `phase9b.provisioning.integration.test.ts` y `provisioning.unit.test.ts`), frontend 24/24, Pao 12/12, type-check, lint, build y `prisma validate`; flujo limpio de 16 pasos sobre base temporal `unyx_commerce_phase9b_clean` sin seed (crear cliente/sitio, módulos MIXED, administrador por enlace manual, almacenamiento local, asistente 17 controles, página CMS publicada, producto digital y servicio reservable, compra digital Sandbox `PAID`, cliente B/aislamiento, suspensión/reactivación, sin duplicados ni secretos en auditoría) y `bookings.integration` 19/19 sobre la misma base temporal.
- **Pendiente/bloqueado:** E2E Playwright (`@playwright/test` no instaló por timeout sin conectividad/caché y no hay Chromium; spec/config creados, no aprobado); actualización manual VPS `/docker/unyx-commerce` con respaldo previo, conciliación del compose local, rebuild de imágenes y migración (comandos exactos en `APROVISIONAMIENTO_NUEVOS_CLIENTES.md`); UNYX Storage/Datafast/SMTP reales sin autorización. No se tocó VPS, DNS, Traefik, Storage productivo ni Pao.

## 25. Fase 9B.1 — Automatización definitiva del despliegue (v0.18)

**Fecha:** 2027-01-01. Detalle completo en `docs/FASE9B_1_AUTOMATIZACION_DESPLIEGUE.md`; documentación operativa actualizada en `docs/INSTALACION_Y_ACTUALIZACIONES.md`, `docs/DESPLIEGUE_VPS_UNYX_COMMERCE.md`, `docs/DESPLIEGUE_STAGING.md`, `docs/DESPLIEGUE_DOCKER_VPS.md`, `docs/APROVISIONAMIENTO_NUEVOS_CLIENTES.md` y `docs/BACKUP_Y_RECUPERACION.md`.

- **Objetivo cumplido:** la actualización habitual en `/docker/unyx-commerce` se limita a `cd /docker/unyx-commerce && git pull && bash deploy.sh`. `deploy.sh` en la raíz es el punto único de entrada; no ejecuta `git pull`, usa `.env.staging` por defecto y permite `--env`/`--env-file`.
- **Preflight:** validación de variables obligatorias sin mostrar secretos (`validate-env.sh`), `docker compose config`, daemon Docker, espacio libre, memoria, red Traefik, volúmenes persistentes reales (`unyx-commerce-postgres-data`, `unyx-commerce-uploads-data`, `unyx-commerce-private-uploads-data`), contenedores existentes, PostgreSQL healthy, detección de despliegues simultáneos con `flock`, commit objetivo y versión anterior (`.deployed-version` o último respaldo).
- **Respaldo y verificación:** `backup-full.sh` genera respaldo atómico de PostgreSQL, multimedia, privados y configuración de recuperación (`recovery/docker-compose.yml`, `recovery/env-file`, `recovery/volumes.txt` con permisos `700/600`) y elimina respaldos incompletos; `verify-backup.sh` valida SHA-256, catálogo PostgreSQL, tar, manifiesto y configuración; `deploy.sh` confirma que los volúmenes respaldados coinciden con los reales y reutiliza un respaldo reciente verificado del mismo commit para evitar duplicados.
- **Imágenes y build:** detección y preservación de imágenes actuales con etiqueta `rollback-*`; preservación del `docker-compose.yml` del commit anterior; etiqueta única `rel-<commit>-<timestamp>`; build secuencial backend → frontend para reducir RAM; el worker reutiliza la imagen del backend; servicios no se detienen durante el build; runtime sin pnpm/Corepack.
- **Migraciones Prisma:** corregido `migrate.sh` para que el código 1 de `prisma migrate status` con migraciones pendientes no aborte el script; clasifica pendientes, conexión, divergencia y migración fallida; detiene backend/worker únicamente si hay pendientes; ejecuta `prisma migrate deploy` con Node directo y verifica estado posterior; nunca ejecuta seed, bootstrap, `migrate reset` ni `db push`.
- **Servicios y verificaciones:** actualización únicamente de backend, worker y frontend (`up -d --no-deps`), conservando PostgreSQL, volúmenes, redes y Traefik; healthchecks de 4 contenedores con timeout configurable, API `/api/health` y `/api/health/ready`, heartbeat del worker y HTTPS frontend/API; la versión se registra solo tras superar todas las verificaciones.
- **Recuperación e idempotencia:** fallo de preflight no modifica nada; fallo de respaldo detiene; fallo de build mantiene la versión anterior; fallo de migración detiene y conserva evidencias sin revertir; fallo de arranque hace rollback automático solo con imágenes/Compose preservados y sin migraciones nuevas; con migraciones aplicadas no se revierte ni restaura automáticamente y se muestran instrucciones. Reintentos: no-op si la versión objetivo ya está healthy; reanudación segura de fallos tempranos; finalización sin rebuild si la interrupción ocurrió con la versión objetivo healthy; bloqueo con recuperación si se interrumpió en migraciones/arranque.
- **Operador y auditoría:** salida `[01/10]..[10/10]` y `DEPLOY COMPLETADO`; sin confirmaciones interactivas en staging; autorización explícita para producción con `--confirm-production` o `ALLOW_PRODUCTION_DEPLOY=APPLY`; logs por despliegue en `logs/deploys/` (sin secretos) con duración, commits, etiquetas, respaldo y resultado; comandos `bash deploy.sh --check`, `--status`, `--help`.
- **Validación:** `infrastructure/scripts/tests/deploy-scripts.test.sh` con Docker/git/curl/flock simulados: **26/26** escenarios aprobados (migraciones pendientes y error de conexión/divergencia/fallo de deploy, respaldo inválido dump/tar/catálogo, reintento con respaldo nuevo tras fallo de verificación, build fallido y reanudación, contenedor unhealthy con y sin migraciones, despliegue repetido, reanudación tardía, bloqueo en migraciones, rollback con Compose preservado, HTTPS externo, autorización producción, lock, ayuda/check/status); `bash -n` correcto en todos los scripts. **Limitación:** CLI Docker disponible (`29.5.3`, Compose `v5.1.4`) pero daemon no disponible (`dockerDesktopLinuxEngine` no encontrado), por lo que no se ejecutaron build/up/migraciones reales en contenedores ni pruebas Traefik; no se conectó al VPS.

## 26. Fase 9B.2 — Estabilización funcional, integración Storage y UX (v0.19)

**Fecha:** 2027-01-01. Detalle completo en `docs/FASE9B_2_ESTABILIZACION_FUNCIONAL_UX.md` y evidencias/limitaciones en `docs/VALIDACION_FASE9B_2.md`; documentación asociada actualizada en `docs/STORAGE_MULTITENANT.md`, `docs/COMMERCE_ENTREGA_DIGITAL.md`, `docs/PROTECCION_ARCHIVOS_DIGITALES.md`, `docs/INTEGRACION_UNYX_STORAGE.md` y guías de despliegue.

- **FIX-01/02 (Multimedia):** `Content-Type` por firma binaria real (resuelve WebP servido como `image/jpeg` con URL `.jpg`), representación optimizada por defecto con fallback `primary→original`, `Content-Length`/`ETag` fuerte/304/`Cache-Control`/`nosniff`; `MediaAssetDto.optimization` y tarjetas con peso/dimensiones/MIME original y entregado, % reducción de transferencia, espacio físico, proveedor, estado, original conservado y fallback/motivo; compatibilidad local/legacy. Pruebas: `mediaOptimization.test.ts` (7), `storageProviderDelivery.test.ts` (4).
- **FIX-03 (Slugs):** `slug.ts` + `SlugField` reutilizables con generación en tiempo real, normalización de acentos/símbolos, edición manual, regeneración explícita, conflicto de ámbito y no sobrescritura de slugs existentes; aplicado a clientes, sitios, productos, categorías y páginas; unicidad/validación definitiva backend. Pruebas: `slug.test.ts` (3).
- **FIX-04 (Categorías):** `CategoryMultiSelect` con búsqueda, múltiple selección, chips, carga, vacío explicativo, creación rápida con slug/publicación y refresco sin perder formulario; persistencia borrador/publicado y aislamiento tenant/site en backend (`validateProductRefs`). Validación UI pendiente de navegador.
- **FIX-05 (Eliminación segura):** modelo `StorageDeletionJob` (migración `20270101230000_phase9b2_storage_consistency_upload_limits`), flujo intención→remoto→local con `PENDING/REMOTE_DELETED/COMPLETED/FAILED`, auditoría, conservación de referencia local si Storage rechaza (403 sin `files:delete`, 429, timeout, 5xx), tratamiento idempotente de 404, limpieza local recuperable y reemplazo seguro; pruebas `storageDeletion.test.ts` (7).
- **FIX-11 (Reconciliación):** reporte dry-run filtrable (visibilidad/tipo) con referencias sin objeto, legacy local, objeto remoto ausente/error, huérfanos candidatos sin borrado automático, eliminaciones pendientes/fallidas/remotas, cargas incompletas, checksums y versiones inconsistentes; historial de jobs/auditoría; acción `retry_deletion` explícita y auditada solo superadmin; UI en Almacenamiento; limitación documentada (sin listado remoto completo en el contrato UNYX actual); pruebas `storageReconciliation.test.ts` (3).
- **FIX-06 (Entrega digital):** `resolveDigitalPolicy` unifica producto→asset→default (3/30); semántica explícita vacío/`null`=ilimitado, `0`=sin descargas/acceso vence al emitirse, `N`=límite; UI guarda/recarga política y muestra textos reales; descarga admin no consume límite; versiones activas/publicadas/con grants protegidas; upload idempotente por checksum; pruebas `digitalPolicyUpload.test.ts` (7). E2E comercial pendiente de PostgreSQL/entorno de prueba.
- **FIX-07/08/09/10 (Cargas grandes y UX):** causa raíz del PDF 8 MB = timeout global axios de 15 s + timeout backend→UNYX de 15 s (Nginx `200M`/buffering y Traefik no eran la causa); se implementó timeout de subida separado/configurable (`VITE_UPLOAD_TIMEOUT_MS`, cálculo por tamaño hasta 30 min), timeout backend→UNYX por tamaño, `diskStorage` temporal, límites por sitio/global multimedia 15 MB y PDF 100 MB (otros digitales 15 MB, validación exacta/+1 byte), `UploadProgress` con progreso real/estados/cancelar/reintentar, cancelación AbortController, verificación antes de reintentar y errores accionables con `Request-Id`/`Correlation-Id` y saneamiento de secretos/URLs. Pruebas `upload.test.ts` (3), `digitalPolicyUpload.test.ts` (7), `storageProviderDelivery.test.ts` (4); matriz real de PDFs y Storage real pendientes.
- **Migración y compatibilidad:** `20270101230000_phase9b2_storage_consistency_upload_limits` agrega columnas nullable `mediaMaxUploadMb`/`digitalMaxUploadMb` en `StorageConfiguration` y crea `StorageDeletionJob`; se aplica automáticamente en `deploy.sh` etapa 07 sin seed/reset/`db push`. Variables nuevas con default (`MEDIA_MAX_UPLOAD_MB=15`, `DIGITAL_MAX_UPLOAD_MB=100`, `VITE_UPLOAD_TIMEOUT_MS=900000`); `.env.staging` existente no necesita edición; `validate-env.sh` valida rangos. Nginx/Traefik sin cambios.
- **Validación local:** backend unitario/no-DB **123/123** (20 archivos; 28 casos nuevos de esta fase; suite dirigida de almacenamiento 34/34), suite completa 123/153 con 30 fallas por PostgreSQL local ausente (`localhost:5434`); frontend **30/30**, typecheck/lint/build OK; backend typecheck/lint/build OK; `prisma validate`/`generate` OK; `envTemplates` 4/4. Docker real (CLI sin daemon), E2E, matriz PDF real, Storage real y staging/VPS quedan pendientes y documentados en `VALIDACION_FASE9B_2.md`.

## 27. Fase 9B.3 — Consistencia de imagen y migraciones en el despliegue (v0.20)

**Fecha:** 2027-01-01. Detalle completo en `docs/FASE9B_3_CONSISTENCIA_MIGRACIONES.md` y evidencias en `docs/VALIDACION_FASE9B_3.md`; documentación operativa actualizada en README, `docs/BACKLOG.md`, `docs/DESPLIEGUE_VPS_UNYX_COMMERCE.md`, `docs/INSTALACION_Y_ACTUALIZACIONES.md`, `docs/DESPLIEGUE_STAGING.md` y `docs/DESPLIEGUE_DOCKER_VPS.md`.

- **Falso positivo detectado en staging (`d3c867e`):** el repositorio y la imagen nueva contenían 16 migraciones, PostgreSQL tenía 15 y el despliegue registró éxito con `migrations_applied=no`, omitiendo `20270101230000_phase9b2_storage_consistency_upload_limits`.
- **Causa raíz reproducida:** `migrate.sh` llamaba a `load_env_file` después de recibir `UNYX_COMMERCE_IMAGE_TAG` exportado por `deploy.sh`; como `.env.staging` conservaba el tag anterior, `export "$key=$value"` sobrescribía la variable y `docker compose run` ejecutaba `prisma migrate status/deploy` con la imagen anterior (15 migraciones). `deploy.sh` continuaba usando su propio export con la imagen nueva (16), los contenedores quedaban healthy y `--check`/`--status`/no-op no verificaban esquema.
- **Selección determinista de imagen:** nuevo `_migrations.sh` + `migrate.sh` capturan el tag explícito antes de `load_env_file` (`MIGRATION_IMAGE_TAG` o `UNYX_COMMERCE_IMAGE_TAG`), lo restauran tras cargar `.env`, y todas las operaciones (`migrate status`, `migrate deploy`, verificación posterior y restauración standalone) se ejecutan con `UNYX_COMMERCE_IMAGE_TAG="$IMAGE_TAG" docker compose ...`; se valida `docker image inspect` y que `docker compose config --images backend` resuelva exactamente la imagen objetivo; se aborta si no coincide. `deploy.sh` transmite explícitamente `MIGRATION_IMAGE_TAG` y `UNYX_COMMERCE_IMAGE_TAG`.
- **Validación obligatoria de tres fuentes:** inventarios por nombre + checksum SHA-256 de `migration.sql` en repositorio (A), imagen objetivo mediante `docker run --rm --entrypoint node <image> -e ...` sobre `/workspace/apps/backend/prisma/migrations` (B), y `_prisma_migrations` mediante `psql` de solo lectura dentro del contenedor PostgreSQL (C). Antes de migrar exige A=B; detecta pendientes, fallidas, revertidas, duplicadas, checksums divergentes, nombres desconocidos y orden inconsistente; cruza el inventario con `prisma migrate status` para detectar contradicciones; después exige A=B=C con 0 pendientes y `migrate status` 0. Solo entonces escribe `APPLIED=yes`/`STATE=CONSISTENT`; nunca registra éxito si la verificación posterior falla. No se compara solo el número de directorios.
- **Recuperación automática e idempotencia real:** el no-op de `deploy.sh` ya no basta con commit registrado + contenedores healthy + `.deployed-version`; evalúa consistencia de migraciones. Si hay `PENDING_MIGRATIONS`/`IMAGE_MISMATCH` recuperable (o imagen objetivo ausente con BD accesible) con el commit ya registrado, ejecuta el flujo completo con respaldo verificado, build de imagen objetivo y reconciliación de migraciones, sin SQL manual ni flags extraordinarios. Ante `MIGRATION_FAILED`/`SCHEMA_INCONSISTENT`/BD no verificable se detiene sin modificar servicios. Tras reconciliar, la siguiente ejecución es no-op real. El caso real de staging se recupera con `git pull && bash deploy.sh`: build nuevo → pre `PENDING_MIGRATIONS` (16/16/15) → `migrate deploy` → post `CONSISTENT` (16/16/16) → healthchecks/HTTPS → `.deployed-version` con `migrations_applied=yes`.
- **Diagnóstico (`--check`/`--status`, solo lectura):** commit objetivo y desplegado, imagen objetivo y efectiva de Compose, imagen en ejecución, migraciones repo/imagen/PostgreSQL, pendientes por nombre, detalles de diferencias y estado `CONSISTENT | PENDING_MIGRATIONS | IMAGE_MISMATCH | MIGRATION_FAILED | SCHEMA_INCONSISTENT | UNVERIFIED`; si la imagen objetivo aún no existe se informa explícitamente (`pendiente-de-build`, `NO VERIFICABLE`) sin compilarla ni crear estado/backups.
- **Seguridad y conservación:** sin cambios de esquema Prisma ni datos; sin seed, bootstrap, reset, `db push` ni modificación manual de historial; se conservan respaldo atómico verificado, preservación de imágenes/Compose, `flock`, recuperación por etapas, rollback seguro solo sin migraciones nuevas y logs sin secretos. `migrate.sh` mantiene ejecución standalone y respaldo previo salvo `SKIP_BACKUP`.
- **Pruebas:** `bash infrastructure/scripts/tests/deploy-scripts.test.sh` → **38/38** aprobadas (26 previas + 12 nuevas de regresión: 15→16 con tag nuevo, tag no sobrescrito por `.env`, mismatch repo/imagen y Compose efectivo, commit desplegado con pendiente reconciliado e idempotencia posterior, despliegue sin migraciones nuevas, historial fallido, post-verificación parcial, PostgreSQL inaccesible, checksum divergente, diagnóstico `--status`/`--check` y target image ausente; conservación de backup/secretos/Compose). `bash -n` OK en todos los scripts.
- **Limitaciones:** daemon Docker y PostgreSQL reales no disponibles en esta máquina (mocks fieles); no se conectó al VPS. La validación real de infraestructura queda para el administrador tras `git pull && bash deploy.sh`.

## 28. Fase 9B.4 — Seguridad y descarga de archivos digitales (v0.21)

**Fecha:** 2026-01-02. Detalle completo en `docs/FASE9B_4_SEGURIDAD_DESCARGAS_DIGITALES.md` y evidencias/limitaciones en `docs/VALIDACION_FASE9B_4.md`; actualizados README, BACKLOG, `docs/COMMERCE_ENTREGA_DIGITAL.md`, `docs/PROTECCION_ARCHIVOS_DIGITALES.md`, `docs/STORAGE_MULTITENANT.md`, `docs/INTEGRACION_UNYX_STORAGE.md` y guías de despliegue.

- **Causa raíz confirmada:** «Descargar (admin)» era un `<a href>` que navegaba con `?token=<JWT>` sin encabezado `Authorization`; `requireAuth` solo acepta Bearer y devolvía 401, mientras el JWT quedaba expuesto en logs/Referer/historial.
- **Descarga administrativa segura:** botón que llama a `downloadDigitalAssetAdmin` (axios autenticado con Bearer, `responseType: blob`, `AbortSignal`, progreso real, timeout separado `VITE_DOWNLOAD_TIMEOUT_MS`, sin clics duplicados, Object URL revocada, nombre original); backend valida auth/audiencia/sessionVersion/rol/módulo/tenant/site/producto/asset, usa la configuración de Storage/API Key cifrada del sitio propietario y hace streaming local/S3/UNYX a archivo temporal `0700/0600` verificando SHA-256 antes de fijar headers; `Content-Type` por bytes reales, `Content-Disposition` RFC 5987, `Content-Length`, `Cache-Control: private, no-store`, `Pragma: no-cache`, `nosniff`, `Referrer-Policy: no-referrer`, `X-Download-Kind: admin`; errores antes de headers (nunca JSON/HTML como PDF).
- **Tokens y logs:** `requireAuth` rechaza JWT en query (`401 TOKEN_IN_QUERY_NOT_ALLOWED`), Bearer estricto, `jwt.verify` con audiencia `admin` estricta y 401 `SESSION_INVALIDATED`; `publicDownloadIcs` rechaza JWT en `query.token` manteniendo tokens opacos/headers; tokens específicos de activación/descarga/verificación/ICS se mantienen como alcance limitado y la página de activación retira el token de la URL; logger Pino, `errorHandler`, 404 y `redactSensitiveText`/`sanitizeRequestUrl` redactan tokens/Bearer/JWT/API keys/URLs; Nginx `unyx_safe` oculta query sensible y no registra Referer/Authorization; `Referrer-Policy: no-referrer` global.
- **Aislamiento y comprador:** pruebas de tenant/sitio/producto ajenos (403/404), sin rutas públicas para privados, Storage del sitio propietario; motor del comprador existente revisado sin duplicar (grant tras pago confirmado, token opaco hasheado/expirable/revocable, límites null/0/N y días null/0/N, versión adquirida, checksum, transacción Serializable con reintento P2034, logs); descarga admin no consume `DownloadGrant`/descargas; headers de descarga comprador con MIME real/RFC 5987/private-no-store/no-referrer.
- **Archivos:** backend `contentDisposition.ts`, `redact.ts`, `storage.*` (getStream/streamObjectToTempFile), `auth.ts`, `errorHandler.ts`, `logger.ts`, `app.ts`, controllers/servicios de commerce/portal/bookings; frontend `download.ts`, `ProductEditorPage`, `AdminAccessAcceptPage`, `commerceService`, `apiError`; `nginx-logging.conf`, `nginx.conf`, Dockerfile, compose/env/validate-env (`VITE_DOWNLOAD_TIMEOUT_MS`, opcional).
- **Pruebas:** backend typecheck/lint/build OK; no-DB **160/164** (4 fallas por PostgreSQL local ausente); **37** pruebas nuevas 9B.4 (auth 5, contentDisposition/redaction/MIME 6, streaming local/UNYX + 19 KB/7.5 MB/25 MB/100 MB 8, controller admin 4, scope admin 3, comprador 11); frontend **36/36** (6 nuevas), typecheck/lint/build OK; streaming sintético SHA-256 verificado; sin migraciones Prisma.
- **Pendiente real:** Nginx/Traefik/Docker reales, UNYX Storage/R2 real (incluido API Key sin lectura y 100 MB), PostgreSQL/E2E compra sandbox y concurrencia real, validación visual en navegador y staging/VPS; no se conectó al VPS ni se tocó infraestructura/datos reales. Documentado procedimiento de respuesta ante exposición de tokens (invalidación por `sessionVersion`/reset administrativo autorizado, sin invalidar sesiones reales desde este entorno).

## 29. Fase 10A.2 — UNYX Storefront BFF y conexión real del catálogo (v0.22)

**Fecha:** 2026-01-02. Detalle en `docs/FASE10A_2_STOREFRONT_BFF.md`, evidencias en `docs/VALIDACION_FASE10A_2.md`, despliegue en `docs/DEPLOY_STAGING_PAO.md` y reutilización en `docs/UNYX_STOREFRONT_BFF_REUTILIZACION.md`. Implementación en repositorio Pao (`server/` + frontend); Commerce solo documentación, sin cambios de código ni migraciones.

- **Arquitectura aprobada implementada:** Navegador → Nginx Pao (`/api/storefront/`) → BFF Fastify/TS (`:3001`, red privada) → UNYX Commerce Storefront API → PostgreSQL/UNYX Storage. El BFF no accede a PostgreSQL ni a UNYX Storage; la credencial `UNYX_STOREFRONT_KEY` existe solo en variables server-side. Nginx solo expone frontend a Traefik; BFF sin puertos publicados.
- **BFF reusable:** `config/env.ts` (Zod), `clients/commerce.client.ts` (siteKey fijo, allowlist explícita, `x-storefront-key`, timeout+AbortSignal, reintentos GET solo ante red/timeout/502/503/504, validación Zod, preservación de códigos 401/403/404/409/422/429/5xx sin filtrar cuerpos), `services/storefront.service.ts` (validación+reescritura de URLs públicas de media), `services/cache.ts` (TTL+ETag/304), `security/rateLimit.ts` (429+Retry-After), `security/session.ts` (base cookies HttpOnly/Secure/SameSite=Lax, HMAC de sesión, CSRF, Origin), `utils/redact.ts`/`correlation.ts`, `routes/health.routes.ts` y `routes/storefront.routes.ts`.
- **Endpoints BFF:** `/health`; `/ready` (lee `getSite` real → 200 ready o 503 `commerce_credentials`/`commerce_unavailable`/`commerce_site_not_found` sin secretos); `/api/storefront/site`, `/pages/:slug`, `/menus/:location`, `/catalog` (pasa `category`, `search`, `featured`, `sort`, `page`, `pageSize` 1..100), `/catalog/categories`, `/catalog/featured`, `/catalog/products/:slug`, `/catalog/products/:slug/related`. No hay proxy genérico; siteKey/tenant/URL por query rechazados (400), rutas inexistentes 404, métodos mutables 405.
- **Seguridad:** validación de config al iniciar sin imprimir valores; CORS restrictivo; headers `nosniff`/`no-referrer`/`X-Frame-Options`/`Permissions-Policy`; bodyLimit; rate limiting configurable; logs Pino redactados (`x-storefront-key`, Authorization, cookies, tokens, API keys, query sensible); correlación `X-Request-Id`/`X-Correlation-Id`; `BFF_TRUST_PROXY` acepta solo `false`, `true` o lista explícita de IPs/CIDR (rechaza hop-count/comodines); staging usa `172.30.0.0/24` (red privada Nginx→BFF) y Nginx conserva el `X-Forwarded-For` saneado por Traefik para que el rate limiting use la IP real del comprador y no la IP interna; secretos fuera de build args/Git/imagen/bundle.
- **Frontend Pao:** `runtime.ts` (`VITE_CATALOG_SOURCE=commerce|demo`, `VITE_PAO_ROOT_MODE=pao|commercial`, `VITE_BFF_BASE_URL=/api/storefront`), `bffClient.ts` sin credenciales, `PaoCatalogProvider` con estados loading/fresh/empty/error/auth/connection/unavailable y sin datos estáticos en Commerce, detalle vía endpoint con relacionados y precios `priceCents`/`compareAtCents`/`offer` del servidor (`formatPriceCents(999)="$9.99 USD"`), `ShopPage`/home/asesorías con errores explícitos, CMS vía BFF manteniendo institucional estático hasta 10A.3, rutas staging `/` Pao y `/demo`→`/`, preview CMS y legales conservados. Carrito/checkout/portal/descargas/reservas bloqueados explícitamente en modo integrado (`FEATURE_NOT_MIGRATED`), sin llamadas directas ni credenciales; legacy solo con `VITE_LEGACY_DIRECT_COMMERCE=true`.
- **Docker/Nginx staging independiente:** `docker-compose.staging.yml` (`pao-barzallo-dev-frontend`, `pao-barzallo-dev-bff`), `Dockerfile.frontend`, `server/Dockerfile`, `nginx.staging.conf`; red privada `pao-internal`; solo frontend en Traefik; healthchecks; `read_only`/`tmpfs`/usuario node/`no-new-privileges`; límites de recursos; archivos originales de la web demo intactos. `.env.staging.example` y `server/.env*.example` sin secretos.
- **Pruebas:** BFF typecheck/build/tests **26/26** con upstream simulado (credencial, siteKey, allowlist, catálogo/vacío/categorías/detalle/relacionados/filtros, precios 999 y promoción, 401/403/404/500/timeout, health/ready, rate limit, CORS, redacción logs, headers, sin fallback); Pao typecheck/build OK, tests **49/49** (26 BFF + 23 frontend: routing/modos/BFF client/precios/hero/DemoHero); bundle sin `x-storefront-key`/`UNYX_STOREFRONT_KEY`; `docker compose config --quiet` OK con env ficticio. **Limitaciones:** daemon Docker no disponible (sin build/up real), sin Commerce staging/credencial real, sin Playwright/navegador (sin validación visual/responsive real), sin lint configurado previamente en Pao; no conectado al VPS.
- **Incidencias Commerce verificadas:** la columna Categoría del listado admin queda "—" porque backend `productSnapshot()` devuelve `categoryIds` pero no `categories` y `ProductsPage.tsx` consume `p.categories`; el editor usa `categoryIds` (persiste). El catálogo público sí usa `categoryIds` publicados filtrados por categorías PUBLISHED/visibles: si la categoría no está publicada o falta en `publishedData`, no aparece en catálogo/filtros públicos. Se documenta corrección independiente recomendada en Commerce; no se implementó workaround en BFF ni se modificó Commerce. Se mantienen pendientes "cambios sin publicar tras publicar" y UI de precios en dólares.
- **Estado Git:** cambios en Pao y documentación en Commerce **sin commit ni push**, a la espera de aprobación (restricción de la fase). Recomendación: aprobar y validar staging con `DEPLOY_STAGING_PAO.md` antes de iniciar 10A.3.

## 30. Fase 10A consolidada — MVP comercial Pao Barzallo (v0.23)

**Fecha:** 2026-01-02. Detalle operativo en `PLAN_LANZAMIENTO_PAO_BARZALLO.md`, `MATRIZ_INCIDENCIAS_PAO_COMMERCE.md`, `VALIDACION_MVP_PAO.md`, `PROGRESO_LANZAMIENTO_PAO.md`, `DEPLOY_STAGING_PAO.md`, `DEPLOY_PRODUCTION_PAO.md` y `CHECKLIST_GO_LIVE_PAO.md`.

- **BFF comercial:** sesión server-side con cookie `HttpOnly; Secure; SameSite=Lax`, rotación en login/logout, CSRF+Origin obligatorios en mutaciones, tokens de comprador/carrito/pedido/reserva/descarga almacenados solo en sesión BFF; rutas explícitas para auth comprador, cuenta/perfil/password, carrito, checkout, pedidos, pagos Sandbox (crear/consultar/simular), descargas streaming, reservas/servicios/availability/holds/confirmación/mine/reschedule/cancel/ICS; `/ready` real; sin proxy genérico; logs redactados; `BFF_TRUST_PROXY` solo IP/CIDR explícitos.
- **Frontend Pao:** `api.ts`/`portalApi.ts`/`bookingApi.ts`/provider/confirmaciones/cuenta usan BFF en modo Commerce; sin JWT/tokens en localStorage/sessionStorage/URL; tokens opacos de enlaces (descarga/verificación/reset) se retiran de la URL tras leerlos; modo demo original conservado; diseño/identidad preservados.
- **Compra digital:** catálogo→producto→carrito→checkout→pago Sandbox verificado por webhook→DownloadGrant/Permission→correo Sandbox→descarga desde cuenta; límites/días/versión/checksum/concurrencia en Commerce; comprador streaming con temporal SHA-256 y headers privados; admin no consume límites; `DIGITAL_DELIVERY`/pedido/pago/plantillas Pao existentes verificadas.
- **Asesorías:** servicios→availability (`America/Guayaquil`)→hold temporal→checkout→pago→confirmación→notificaciones→Mis asesorías/reprogramar/cancelar/ICS; prevención de doble reserva/holds vía motor existente.
- **Incidencias:** INC-03 DTO admin incluye `categories` sin alterar snapshot público; INC-10 comparación canónica borrador/publicado; INC-09 precios admin en USD con conversión exacta a centavos; INC-12 streaming comprador; INC-14 sin tokens en storage; INC-17 proxy confiable/rate limit; matriz completa INC-01..17 documentada con estado implementación/prueba local/staging pendiente.
- **DEV/PROD:** `docker-compose.staging.yml` (`pao-barzallo-dev`, 172.30.0.0/24, `dev.pbarzallo.unyxsolutions.com`) y `docker-compose.production.yml` (`pao-barzallo-prod`, 172.31.0.0/24, `www.paobarzallo.com` + redirect apex, API/panel prod independientes, `nginx.production.conf`); BFF sin puertos host; recursos 256MB/0.75CPU BFF + 128MB/0.5CPU frontend por entorno; scripts `deploy-staging.sh`/`deploy-production.sh` (`--check`/`--status`/`--help`, producción con `--confirm-production`/`ALLOW_PRODUCTION_DEPLOY=APPLY`, flock, validación env sin secretos, compose config quiet, red/DNS, build versionado, health/ready/HTTPS, rollback, logs sin secretos, idempotencia) manteniendo `deploy.sh` demo intacto.
- **Pruebas locales:** BFF `34/34` (incluye 8 flujos comerciales simulados); Pao `57/57`; Commerce backend unitarias nuevas `publishState` (3) y `portalDownload` (13, streaming comprador); frontend `money.test.ts` (3); typecheck/build/lint Commerce OK; compose config DEV/PROD OK con env ficticio; bundle sin credenciales; scripts `--help`/guard producción/sintaxis OK. **No ejecutado:** Docker build/up real, PostgreSQL/Storage/R2/SMTP reales, E2E navegador/Playwright, pagos/correos reales, despliegue/transferencia PROD (sin VPS).

