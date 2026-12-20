# Backlog de UNYX Commerce

Actualizado: 2026-12-20 (cierre de Fase 2 — CMS). Referencia funcional:
`docs/UNYX_Commerce_Documento_Maestro_v0.1.md`.

## Completado

- UC-01/UC-02: base técnica, monorepo, Docker configurado, PostgreSQL/Prisma,
  healthchecks y primera entrega (login, dashboards, clientes, selector).
- UC-03 (parcial): tenancy `Tenant`/`Site`, roles `SUPER_ADMIN`/`CLIENT_ADMIN`,
  aislamiento backend probado; pendiente Membership/Domain y roles granulares.
- UC-04 (base): biblioteca multimedia por cliente/sitio, subida validada,
  alt text, dimensiones, reemplazo y referencias; pendientes recorte/S3.
- UC-05 (Hero): registro de bloques, editor visual de tres paneles, borrador,
  publicación, historial y restauración; resto de bloques pendiente.
- Identidad visual y Menús implementados para el piloto.

## Próximas prioridades CMS (H2)

| ID | Tarea | Prioridad |
|---|---|---|
| CMS-01 | Bloques registrados restantes: Header/navegación, Sobre mí, Cinta de marca, Asesorías destacadas, Pasos, Shop destacado, Galería, Newsletter/contacto, FAQ, Footer | P0/P1 |
| CMS-02 | Vista previa de una revisión histórica sin restaurarla y comparación de versiones | P1 |
| CMS-03 | Borrador/publicación para menús (hoy se publican al guardar) | P1 |
| CMS-04 | Almacenamiento S3/MinIO y URLs firmadas/optimización de imágenes | P1 |
| CMS-05 | Recorte de imágenes en el panel y generación de miniaturas derivadas | P1 |
| CMS-06 | Plantillas de página aprobadas y duplicado controlado de secciones | P1 |
| CMS-07 | Vista previa pública con enlace temporal no indexable (token firmado) | P1 |
| CMS-08 | SEO editable por página (metadatos, Open Graph) | P1 |
| CMS-09 | Roles Editor CMS / Operador comercial / Gestor reservas y permisos por recurso | P1 |
| CMS-10 | Auditoría detallada de cambios (AuditLog) y outbox `page.published` | P1 |
| CMS-11 | RLS de PostgreSQL como defensa adicional y pruebas de contexto | P1 |
| CMS-12 | Multidioma y programación editorial | P2 |
| CMS-13 | SDK público tipado (`packages/storefront-sdk`) y adaptador para React de Pao Barzallo | P0 siguiente hito |
| CMS-14 | Pruebas E2E del editor (Playwright) y verificación visual desktop/mobile | P1 |
| CMS-15 | Verificación real de Docker Compose, migraciones, seed y persistencia de uploads en entorno con Docker | P0 operativa |

## Hitos posteriores (fuera de esta fase)

- **UC-06**: conectar la API pública del CMS al frontend real de Pao Barzallo sin
  modificar producción todavía; manteniendo el diseño existente.
- **UC-07/08**: catálogo, categorías y productos digitales/reservables (precios
  en centavos, estados, recomendaciones).
- **UC-09 a UC-11**: carrito, checkout, pedidos, pago sandbox, descargas
  privadas y correo.
- **UC-12/13**: calendario, disponibilidad, bloqueos y reservas.
- **UC-14/15**: pedidos/clientes/reservas/reportes, auditoría, backups y
  restauración probada.
- **Gestión**: notificaciones, reportes, integraciones, usuarios y permisos
  definitivos, configuración general de plataforma.
- **Restricciones vigentes**: sin pasarelas de pago reales, sin checkout, sin
  reservas y sin modificar el frontend público de Pao en esta fase.
