import { prisma } from "../../config/prisma.js";
import { AppError } from "../../middleware/errorHandler.js";
import { computeTax } from "../commerce/commerce.checkout.js";
import { DEFAULT_TEMPLATES } from "../notifications/notifications.templates.js";
import type { SiteScope } from "../cms/scope.js";
import { computeServiceCompleteness, serviceInclude } from "../bookings/bookings.availability.js";
import { getSiteModules, MODULE_LABELS } from "../provisioning/siteModules.js";
import type { PlatformModuleKey } from "@unyx-commerce/shared-types";

export type ChecklistStatus = "COMPLETED" | "PENDING" | "ATTENTION" | "NOT_APPLICABLE";

export interface ChecklistItem {
  key: string;
  label: string;
  group: string;
  description: string;
  status: ChecklistStatus;
  detail: string;
  route: string;
  businessModels: string[];
}

function item(
  key: string,
  label: string,
  group: string,
  description: string,
  status: ChecklistStatus,
  detail: string,
  route: string,
  businessModels: string[] = ["ALL"]
): ChecklistItem {
  return { key, label, group, description, status, detail, route, businessModels };
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export async function getSetupChecklist(scope: SiteScope) {
  const tenantId = scope.tenantId;
  const siteId = scope.siteId;
  const [
    tenant,
    site,
    pages,
    menus,
    globals,
    theme,
    themeRevisions,
    products,
    categories,
    digitalAssets,
    paymentConfigs,
    mailConfigs,
    templates,
    bookingServices,
    resources,
    schedules,
    legalPages,
  ] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    prisma.site.findFirst({ where: { id: siteId, tenantId } }),
    prisma.page.findMany({ where: { tenantId, siteId }, select: { id: true, slug: true, status: true, draftRevisionId: true, publishedRevisionId: true }, orderBy: { updatedAt: "desc" } }),
    prisma.menu.findMany({ where: { tenantId, siteId }, include: { items: { where: { visible: true } } } }),
    prisma.globalContent.findMany({ where: { tenantId, siteId, key: { in: ["HEADER", "FOOTER", "SEO"] } }, include: { publishedRevision: true } }),
    prisma.theme.findUnique({ where: { siteId } }),
    prisma.themeRevision.count({ where: { tenantId, siteId } }),
    prisma.product.findMany({ where: { tenantId, siteId }, select: { id: true, name: true, type: true, status: true, priceCents: true, taxConfig: true, publishedData: true } }),
    prisma.productCategory.findMany({ where: { tenantId, siteId }, select: { id: true, slug: true, name: true } }),
    prisma.digitalAsset.findMany({ where: { tenantId, siteId, active: true }, select: { productId: true } }),
    prisma.paymentProviderConfig.findMany({ where: { tenantId, siteId }, select: { provider: true, environment: true, enabled: true, validatedAt: true, credentialsCiphertext: true } }),
    prisma.mailTransportConfig.findMany({ where: { tenantId, siteId }, select: { environment: true, enabled: true, host: true, fromEmail: true, siteUrl: true } }),
    prisma.notificationTemplate.findMany({ where: { tenantId, siteId }, select: { key: true, status: true } }),
    prisma.bookingService.findMany({ where: { tenantId, siteId }, include: serviceInclude }),
    prisma.bookingResource.findMany({ where: { tenantId, siteId, active: true }, select: { id: true, name: true } }),
    prisma.availabilitySchedule.findMany({ where: { tenantId, siteId }, include: { rules: true, _count: { select: { services: true, resources: true } } } }),
    prisma.page.findMany({ where: { tenantId, siteId, slug: { in: ["politica-de-privacidad", "terminos-y-condiciones"] } }, select: { slug: true, status: true, publishedRevisionId: true } }),
  ]);

  if (!tenant || !site) throw new AppError(404, "SITE_NOT_FOUND", "Sitio no encontrado");
  const productTypes = new Set(products.map((p) => p.type));
  const businessModels: string[] = [];
  if (productTypes.has("DIGITAL")) businessModels.push("DIGITAL_STORE");
  if (productTypes.has("PHYSICAL")) businessModels.push("PHYSICAL_STORE");
  if (productTypes.has("SERVICE") || productTypes.has("BOOKABLE_SERVICE") || bookingServices.length > 0) businessModels.push("SERVICES");
  if (productTypes.has("BOOKABLE_SERVICE") || bookingServices.length > 0) businessModels.push("BOOKINGS");
  if (businessModels.length > 1) businessModels.push("MIXED");
  if (businessModels.length === 0) businessModels.push("GENERAL");

  const items: ChecklistItem[] = [];

  // 1. Información de empresa
  if (tenant.name && site.name && tenant.contactEmail) {
    items.push(item("company", "Información de empresa", "Configuración", "Nombre del negocio, sitio y correo de contacto.", "COMPLETED", `${tenant.name} · ${tenant.contactEmail}`, "/configuracion"));
  } else {
    items.push(item("company", "Información de empresa", "Configuración", "Nombre del negocio, sitio y correo de contacto.", tenant.name && site.name ? "ATTENTION" : "PENDING", !tenant.contactEmail ? "Falta el correo de contacto de la empresa." : "Completa la información básica de la empresa.", "/configuracion"));
  }

  // 2. Identidad visual
  if (theme && themeRevisions > 0 && (theme.logoMediaId || theme.revision > 1)) {
    items.push(item("visual_identity", "Identidad visual", "Sitio web", "Colores, tipografías, logotipo y favicon publicados.", "COMPLETED", `Tema v${theme.revision} configurado${theme.logoMediaId ? " con logotipo" : ""}.`, "/sitio-web/identidad-visual"));
  } else if (theme) {
    items.push(item("visual_identity", "Identidad visual", "Sitio web", "Colores, tipografías, logotipo y favicon publicados.", "ATTENTION", theme.logoMediaId ? "Tema configurado sin revisión publicada." : "Falta publicar una identidad visual con logotipo/favicon.", "/sitio-web/identidad-visual"));
  } else {
    items.push(item("visual_identity", "Identidad visual", "Sitio web", "Colores, tipografías, logotipo y favicon publicados.", "PENDING", "Aún no se ha configurado el tema del sitio.", "/sitio-web/identidad-visual"));
  }

  // 3. Dominio y sitio web
  if (site.domain && site.status === "ACTIVE") {
    items.push(item("domain", "Dominio y sitio web", "Sitio web", "Dominio configurado y sitio activo.", "COMPLETED", `${site.domain} · ${site.status}`, "/configuracion"));
  } else if (site.domain) {
    items.push(item("domain", "Dominio y sitio web", "Sitio web", "Dominio configurado y sitio activo.", "ATTENTION", `Dominio ${site.domain} configurado pero el sitio está ${site.status}.`, "/configuracion"));
  } else {
    items.push(item("domain", "Dominio y sitio web", "Sitio web", "Dominio configurado y sitio activo.", "PENDING", "Falta configurar el dominio público del sitio.", "/configuracion"));
  }

  // 4. Páginas publicadas
  const publishedPages = pages.filter((p) => p.status === "PUBLISHED" && p.publishedRevisionId);
  const unpublishedChanges = pages.filter((p) => p.status !== "ARCHIVED" && p.draftRevisionId && p.draftRevisionId !== p.publishedRevisionId);
  const hasHome = publishedPages.some((p) => p.slug === "inicio");
  if (publishedPages.length > 0 && hasHome && unpublishedChanges.length === 0) {
    items.push(item("pages", "Páginas publicadas", "Sitio web", "Página de inicio y páginas internas publicadas sin borradores pendientes.", "COMPLETED", `${publishedPages.length} página(s) publicadas.`, "/sitio-web/paginas"));
  } else if (publishedPages.length > 0) {
    items.push(item("pages", "Páginas publicadas", "Sitio web", "Página de inicio y páginas internas publicadas sin borradores pendientes.", "ATTENTION", `${publishedPages.length} publicada(s)${!hasHome ? "; falta publicar la página inicio" : ""}${unpublishedChanges.length ? `; ${unpublishedChanges.length} con cambios sin publicar` : ""}.`, "/sitio-web/paginas"));
  } else {
    items.push(item("pages", "Páginas publicadas", "Sitio web", "Página de inicio y páginas internas publicadas sin borradores pendientes.", "PENDING", "No hay páginas publicadas todavía.", "/sitio-web/paginas"));
  }

  // 5. Menús
  const headerMenu = menus.find((m) => m.location === "HEADER");
  const footerMenu = menus.find((m) => m.location === "FOOTER");
  const headerOk = Boolean(headerMenu && headerMenu.items.length > 0);
  const footerOk = Boolean(footerMenu && footerMenu.items.length > 0);
  if (headerOk && footerOk) {
    items.push(item("menus", "Menús", "Sitio web", "Menú principal y menú del pie con enlaces visibles.", "COMPLETED", `Header: ${headerMenu!.items.length} · Footer: ${footerMenu!.items.length} enlaces.`, "/sitio-web/menus"));
  } else if (headerOk || footerOk) {
    items.push(item("menus", "Menús", "Sitio web", "Menú principal y menú del pie con enlaces visibles.", "ATTENTION", !headerOk ? "Falta menú principal (HEADER) con enlaces visibles." : "Falta menú del pie (FOOTER) con enlaces visibles.", "/sitio-web/menus"));
  } else {
    items.push(item("menus", "Menús", "Sitio web", "Menú principal y menú del pie con enlaces visibles.", "PENDING", "No hay menús configurados con enlaces visibles.", "/sitio-web/menus"));
  }

  // 6. Información de contacto
  const footerGlobal = globals.find((g) => g.key === "FOOTER" && g.publishedRevision);
  const footerData = asObject(footerGlobal?.publishedRevision?.data);
  const contactEmail = typeof footerData.contactEmail === "string" ? footerData.contactEmail.trim() : "";
  if (contactEmail) {
    items.push(item("contact", "Información de contacto", "Sitio web", "Correo de contacto y datos globales publicados.", "COMPLETED", `Correo público: ${contactEmail}`, "/sitio-web/globales"));
  } else if (footerGlobal) {
    items.push(item("contact", "Información de contacto", "Sitio web", "Correo de contacto y datos globales publicados.", "ATTENTION", "El bloque global del pie está publicado pero sin correo de contacto.", "/sitio-web/globales"));
  } else {
    items.push(item("contact", "Información de contacto", "Sitio web", "Correo de contacto y datos globales publicados.", "PENDING", "Falta publicar la información global de contacto.", "/sitio-web/globales"));
  }

  // 7. Productos
  const publishedProducts = products.filter((p) => p.status === "PUBLISHED");
  if (publishedProducts.length > 0) {
    items.push(item("products", "Productos", "Comercio", "Productos publicados y listos para el catálogo.", "COMPLETED", `${publishedProducts.length} producto(s) publicado(s) de ${products.length}.`, "/comercio/productos"));
  } else if (products.length > 0) {
    items.push(item("products", "Productos", "Comercio", "Productos publicados y listos para el catálogo.", "ATTENTION", `${products.length} producto(s) creado(s) pero ninguno publicado.`, "/comercio/productos"));
  } else {
    items.push(item("products", "Productos", "Comercio", "Productos publicados y listos para el catálogo.", "PENDING", "No hay productos creados.", "/comercio/productos"));
  }

  // 8. Categorías
  if (products.length === 0) {
    items.push(item("categories", "Categorías", "Comercio", "Categorías activas para organizar el catálogo.", "NOT_APPLICABLE", "Sin productos todavía; aplica cuando exista catálogo.", "/comercio/categorias", ["DIGITAL_STORE", "PHYSICAL_STORE", "SERVICES", "BOOKINGS", "MIXED", "GENERAL"]));
  } else {
    const uncategorized = await prisma.product.count({ where: { tenantId, siteId, status: "PUBLISHED", categories: { none: {} } } });
    if (categories.length > 0 && uncategorized === 0) {
      items.push(item("categories", "Categorías", "Comercio", "Categorías activas para organizar el catálogo.", "COMPLETED", `${categories.length} categoría(s); todos los productos publicados están clasificados.`, "/comercio/categorias"));
    } else if (categories.length > 0) {
      items.push(item("categories", "Categorías", "Comercio", "Categorías activas para organizar el catálogo.", "ATTENTION", `${uncategorized} producto(s) publicado(s) sin categoría.`, "/comercio/categorias"));
    } else {
      items.push(item("categories", "Categorías", "Comercio", "Categorías activas para organizar el catálogo.", "PENDING", "No hay categorías activas configuradas.", "/comercio/categorias"));
    }
  }

  // 9. Impuestos
  const pricedProducts = products.filter((p) => p.priceCents !== null);
  if (products.length === 0) {
    items.push(item("taxes", "Impuestos", "Comercio", "Configuración tributaria válida en los productos con precio.", "NOT_APPLICABLE", "Sin productos que gravar.", "/comercio/productos"));
  } else {
    const invalidTax = pricedProducts.filter((p) => {
      const pub = asObject(p.publishedData);
      const taxConfig = pub.taxConfig ?? p.taxConfig;
      return Boolean(computeTax(p.priceCents ?? 0, taxConfig).issue);
    });
    if (pricedProducts.length > 0 && invalidTax.length === 0) {
      items.push(item("taxes", "Impuestos", "Comercio", "Configuración tributaria válida en los productos con precio.", "COMPLETED", `${pricedProducts.length} producto(s) con configuración tributaria válida.`, "/comercio/productos"));
    } else if (pricedProducts.length === 0) {
      items.push(item("taxes", "Impuestos", "Comercio", "Configuración tributaria válida en los productos con precio.", "PENDING", "Los productos aún no tienen precio/configuración tributaria.", "/comercio/productos"));
    } else {
      items.push(item("taxes", "Impuestos", "Comercio", "Configuración tributaria válida en los productos con precio.", "ATTENTION", `${invalidTax.length} producto(s) con configuración tributaria incompleta: ${invalidTax.slice(0, 3).map((p) => p.name).join(", ")}${invalidTax.length > 3 ? "…" : ""}.`, "/comercio/productos"));
    }
  }

  // 10. Archivos digitales
  const digitalProducts = products.filter((p) => p.type === "DIGITAL");
  if (digitalProducts.length === 0) {
    items.push(item("digital_files", "Archivos digitales", "Comercio", "Archivos activos asociados a productos digitales.", "NOT_APPLICABLE", "El negocio no tiene productos digitales.", "/comercio/productos", ["PHYSICAL_STORE", "SERVICES", "BOOKINGS", "GENERAL", "DIGITAL_STORE", "MIXED"]));
  } else {
    const withAsset = new Set(digitalAssets.map((a) => a.productId));
    const missing = digitalProducts.filter((p) => !withAsset.has(p.id));
    if (missing.length === 0) {
      items.push(item("digital_files", "Archivos digitales", "Comercio", "Archivos activos asociados a productos digitales.", "COMPLETED", `${digitalProducts.length} producto(s) digital(es) con archivo activo.`, "/comercio/productos"));
    } else {
      items.push(item("digital_files", "Archivos digitales", "Comercio", "Archivos activos asociados a productos digitales.", "ATTENTION", `${missing.length} producto(s) digital(es) sin archivo activo: ${missing.slice(0, 3).map((p) => p.name).join(", ")}.`, "/comercio/productos"));
    }
  }

  // 11. Métodos de pago
  const enabledProd = paymentConfigs.filter((c) => c.enabled && c.environment === "PRODUCTION");
  const enabledSandbox = paymentConfigs.filter((c) => c.enabled && c.environment === "SANDBOX");
  if (enabledProd.length > 0 && enabledProd.some((c) => c.validatedAt && c.credentialsCiphertext)) {
    items.push(item("payments", "Métodos de pago", "Comercio", "Pasarela habilitada y validada para el entorno correspondiente.", "COMPLETED", `${enabledProd.length} configuración(es) de producción habilitada(s).`, "/comercio/pagos"));
  } else if (enabledSandbox.length > 0) {
    items.push(item("payments", "Métodos de pago", "Comercio", "Pasarela habilitada y validada para el entorno correspondiente.", "ATTENTION", `Solo hay ${enabledSandbox.length} método(s) Sandbox de pruebas habilitado(s); la pasarela real de producción está pendiente.`, "/comercio/pagos"));
  } else {
    items.push(item("payments", "Métodos de pago", "Comercio", "Pasarela habilitada y validada para el entorno correspondiente.", "PENDING", "No hay métodos de pago habilitados.", "/comercio/pagos"));
  }

  // 12. Correo electrónico
  const activeMail = mailConfigs.find((m) => m.enabled && m.host && m.fromEmail && m.siteUrl);
  const sandboxMail = mailConfigs.find((m) => m.enabled && m.environment === "SANDBOX" && m.siteUrl);
  if (activeMail && activeMail.environment === "PRODUCTION") {
    items.push(item("email", "Correo electrónico", "Gestión", "Transporte SMTP configurado para notificaciones.", "COMPLETED", `SMTP ${activeMail.host} · ${activeMail.fromEmail}`, "/gestion/notificaciones"));
  } else if (sandboxMail) {
    items.push(item("email", "Correo electrónico", "Gestión", "Transporte SMTP configurado para notificaciones.", "ATTENTION", `Configurado solo para Sandbox/pruebas (${sandboxMail.host}); el SMTP de producción está pendiente.`, "/gestion/notificaciones"));
  } else {
    items.push(item("email", "Correo electrónico", "Gestión", "Transporte SMTP configurado para notificaciones.", "PENDING", "No hay transporte de correo habilitado.", "/gestion/notificaciones"));
  }

  // 13. Plantillas de notificaciones
  const expectedKeys = DEFAULT_TEMPLATES.map((t) => t.key);
  const publishedKeys = new Set(templates.filter((t) => t.status === "PUBLISHED").map((t) => t.key));
  const missingTemplates = expectedKeys.filter((k) => !publishedKeys.has(k));
  if (missingTemplates.length === 0) {
    items.push(item("templates", "Plantillas de notificaciones", "Gestión", "Plantillas transaccionales obligatorias publicadas.", "COMPLETED", `${expectedKeys.length} plantillas publicadas.`, "/gestion/notificaciones"));
  } else if (publishedKeys.size > 0) {
    items.push(item("templates", "Plantillas de notificaciones", "Gestión", "Plantillas transaccionales obligatorias publicadas.", "ATTENTION", `${publishedKeys.size} de ${expectedKeys.length} plantillas publicadas. Faltan: ${missingTemplates.slice(0, 4).join(", ")}${missingTemplates.length > 4 ? "…" : ""}.`, "/gestion/notificaciones"));
  } else {
    items.push(item("templates", "Plantillas de notificaciones", "Gestión", "Plantillas transaccionales obligatorias publicadas.", "PENDING", "No hay plantillas de notificaciones publicadas.", "/gestion/notificaciones"));
  }

  // 14. Servicios
  const bookableProducts = products.filter((p) => p.type === "BOOKABLE_SERVICE" || p.type === "SERVICE");
  if (bookableProducts.length === 0 && bookingServices.length === 0) {
    items.push(item("services", "Servicios", "Reservas", "Servicios reservables configurados y completos.", "NOT_APPLICABLE", "El negocio no comercializa servicios reservables.", "/reservas/servicios", ["DIGITAL_STORE", "PHYSICAL_STORE", "GENERAL", "SERVICES", "BOOKINGS", "MIXED"]));
  } else {
    const complete = bookingServices.filter((s) => computeServiceCompleteness(s).complete);
    const incomplete = bookingServices.length - complete.length;
    const unconfigured = Math.max(0, bookableProducts.length - bookingServices.length);
    if (bookingServices.length === 0) {
      items.push(item("services", "Servicios", "Reservas", "Servicios reservables configurados y completos.", "PENDING", `${bookableProducts.length} producto(s) reservable(s) sin configuración de servicio.`, "/reservas/servicios"));
    } else if (incomplete === 0 && unconfigured === 0) {
      items.push(item("services", "Servicios", "Reservas", "Servicios reservables configurados y completos.", "COMPLETED", `${complete.length} servicio(s) completo(s).`, "/reservas/servicios"));
    } else {
      items.push(item("services", "Servicios", "Reservas", "Servicios reservables configurados y completos.", "ATTENTION", `${incomplete} servicio(s) incompleto(s)${unconfigured ? ` y ${unconfigured} producto(s) sin configurar` : ""}.`, "/reservas/servicios"));
    }
  }

  // 15. Profesionales / recursos
  if (bookingServices.length === 0 && bookableProducts.length === 0) {
    items.push(item("resources", "Profesionales y recursos", "Reservas", "Profesionales, salas o recursos activos asignados a servicios.", "NOT_APPLICABLE", "No hay servicios reservables configurados.", "/reservas/disponibilidad"));
  } else if (resources.length > 0) {
    items.push(item("resources", "Profesionales y recursos", "Reservas", "Profesionales, salas o recursos activos asignados a servicios.", "COMPLETED", `${resources.length} recurso(s) activo(s).`, "/reservas/disponibilidad"));
  } else {
    items.push(item("resources", "Profesionales y recursos", "Reservas", "Profesionales, salas o recursos activos asignados a servicios.", "PENDING", "No hay profesionales/recursos activos configurados.", "/reservas/disponibilidad"));
  }

  // 16. Disponibilidad
  const validSchedules = schedules.filter((s) => s.active && s.rules.length > 0);
  if (bookingServices.length === 0 && bookableProducts.length === 0) {
    items.push(item("availability", "Disponibilidad", "Reservas", "Horarios activos con reglas para recursos o servicios.", "NOT_APPLICABLE", "No hay servicios reservables configurados.", "/reservas/disponibilidad"));
  } else if (validSchedules.length > 0) {
    const withRulesOrHours = schedules.every((s) => !s.active || s.rules.length > 0);
    if (withRulesOrHours) items.push(item("availability", "Disponibilidad", "Reservas", "Horarios activos con reglas para recursos o servicios.", "COMPLETED", `${validSchedules.length} horario(s) activo(s) con reglas.`, "/reservas/disponibilidad"));
    else items.push(item("availability", "Disponibilidad", "Reservas", "Horarios activos con reglas para recursos o servicios.", "ATTENTION", "Existen horarios activos sin reglas configuradas.", "/reservas/disponibilidad"));
  } else if (schedules.length > 0) {
    items.push(item("availability", "Disponibilidad", "Reservas", "Horarios activos con reglas para recursos o servicios.", "ATTENTION", "Los horarios existen pero no tienen reglas activas.", "/reservas/disponibilidad"));
  } else {
    items.push(item("availability", "Disponibilidad", "Reservas", "Horarios activos con reglas para recursos o servicios.", "PENDING", "No hay horarios de disponibilidad configurados.", "/reservas/disponibilidad"));
  }

  // 17. Políticas y condiciones
  const publishedLegal = new Set(legalPages.filter((p) => p.status === "PUBLISHED" && p.publishedRevisionId).map((p) => p.slug));
  const legalMissing = ["politica-de-privacidad", "terminos-y-condiciones"].filter((slug) => !publishedLegal.has(slug));
  const servicePoliciesPending = bookingServices.filter((s) => !s.cancellationPolicy || !s.reschedulePolicy).length;
  if (legalMissing.length === 0 && servicePoliciesPending === 0) {
    items.push(item("policies", "Políticas y condiciones", "Sitio web", "Políticas legales publicadas y políticas de reservas configuradas.", "COMPLETED", "Política de privacidad, términos y políticas de servicio configuradas.", "/sitio-web/paginas"));
  } else if (legalMissing.length === 0) {
    items.push(item("policies", "Políticas y condiciones", "Sitio web", "Políticas legales publicadas y políticas de reservas configuradas.", "ATTENTION", `${servicePoliciesPending} servicio(s) sin política de cancelación/reprogramación.`, "/reservas/servicios"));
  } else if (publishedLegal.size > 0) {
    items.push(item("policies", "Políticas y condiciones", "Sitio web", "Políticas legales publicadas y políticas de reservas configuradas.", "ATTENTION", `Falta publicar: ${legalMissing.join(", ")}${servicePoliciesPending ? `; ${servicePoliciesPending} servicio(s) sin políticas` : ""}.`, "/sitio-web/paginas"));
  } else {
    items.push(item("policies", "Políticas y condiciones", "Sitio web", "Políticas legales publicadas y políticas de reservas configuradas.", "PENDING", "No hay políticas legales publicadas.", "/sitio-web/paginas"));
  }

  const moduleState = await getSiteModules(siteId, tenantId);
  const moduleRequired: Record<string, PlatformModuleKey[]> = {
    visual_identity: ["CMS"],
    domain: ["CMS"],
    pages: ["CMS"],
    menus: ["CMS"],
    contact: ["CMS"],
    policies: ["CMS"],
    products: ["CATALOG"],
    categories: ["CATALOG"],
    taxes: ["CATALOG"],
    digital_files: ["DIGITAL_PRODUCTS"],
    payments: ["PAYMENTS"],
    email: ["NOTIFICATIONS"],
    templates: ["NOTIFICATIONS"],
    services: ["SERVICES", "BOOKINGS"],
    resources: ["BOOKINGS"],
    availability: ["BOOKINGS"],
  };
  for (const current of items) {
    const required = moduleRequired[current.key];
    if (!required) continue;
    const anyEnabled = required.some((key) => moduleState.state.modules[key]);
    if (!anyEnabled) {
      const labels = required.map((key) => MODULE_LABELS[key]).join(" / ");
      current.status = "NOT_APPLICABLE";
      current.detail = `Módulo deshabilitado para este sitio (${labels}).`;
    }
  }

  const summary = {
    completed: items.filter((i) => i.status === "COMPLETED").length,
    pending: items.filter((i) => i.status === "PENDING").length,
    attention: items.filter((i) => i.status === "ATTENTION").length,
    notApplicable: items.filter((i) => i.status === "NOT_APPLICABLE").length,
    totalApplicable: items.filter((i) => i.status !== "NOT_APPLICABLE").length,
  };
  const overallStatus: ChecklistStatus = summary.attention > 0 ? "ATTENTION" : summary.pending > 0 ? "PENDING" : "COMPLETED";
  const completionPct = summary.totalApplicable > 0 ? Math.round((summary.completed / summary.totalApplicable) * 100) : 100;

  return {
    tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug },
    site: { id: site.id, name: site.name, slug: site.slug, domain: site.domain, status: site.status, timezone: site.timezone },
    businessModels: [...new Set(businessModels)],
    modules: moduleState.state,
    moduleConfigSource: moduleState.source,
    summary: { ...summary, overallStatus, completionPct },
    items,
    generatedAt: new Date().toISOString(),
  };
}
