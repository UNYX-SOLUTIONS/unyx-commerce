import { test, expect } from "@playwright/test";

/**
 * E2E Fase 9B — flujo de aprovisionamiento desde la interfaz.
 * Requisitos para ejecutarlo:
 *   - Backend y frontend locales levantados contra base limpia migrada (sin seed).
 *   - SUPER_ADMIN creado con bootstrap.
 *   - `@playwright/test` y navegador Chromium instalados.
 * Variables: PHASE9B_SUPER_EMAIL, PHASE9B_SUPER_PASSWORD, PHASE9B_E2E_BASE_URL.
 * No modifica VPS, DNS, Traefik ni Pao.
 */
const SUPER_EMAIL = process.env.PHASE9B_SUPER_EMAIL || "superadmin@phase9b.invalid";
const SUPER_PASSWORD = process.env.PHASE9B_SUPER_PASSWORD || "SuperAdmin9B2026!";
const SUFFIX = Date.now().toString(36);

test.describe("Fase 9B — gestión de clientes y aprovisionamiento multitenant", () => {
  test("SUPER_ADMIN crea cliente y sitio, configura módulos, invita administrador y verifica estados", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel(/correo/i).fill(SUPER_EMAIL);
    await page.getByLabel(/contraseña/i).fill(SUPER_PASSWORD);
    await page.getByRole("button", { name: /iniciar sesión/i }).click();
    await expect(page).toHaveURL(/dashboard/);

    await page.goto("/clientes");
    await expect(page.getByRole("heading", { name: /Clientes/i })).toBeVisible();

    // Si la base está limpia, se muestra estado vacío con CTA "Crear primer cliente".
    if (await page.getByRole("button", { name: /Crear primer cliente/i }).isVisible().catch(() => false)) {
      await page.getByRole("button", { name: /Crear primer cliente/i }).click();
    } else {
      await page.getByRole("button", { name: /Nuevo cliente/i }).click();
    }

    await page.getByLabel(/Nombre comercial/i).fill(`Cliente E2E ${SUFFIX}`);
    await page.getByLabel(/Slug único/i).fill(`cliente-e2e-${SUFFIX}`);
    await page.getByLabel(/Correo de contacto/i).fill(`e2e-${SUFFIX}@demo.invalid`);
    await page.getByLabel(/Crear también el primer sitio web/i).check();
    await page.getByLabel(/Nombre del sitio/i).fill(`Sitio E2E ${SUFFIX}`);
    await page.getByLabel(/Dominio principal/i).fill(`e2e-${SUFFIX}.demo.invalid`);
    await page.getByLabel(/Perfil modular inicial/i).selectOption("DIGITAL_STORE");
    await page.getByRole("button", { name: /Crear cliente y sitio/i }).click();

    // Al crear el sitio se selecciona y se abre el asistente de 17 controles.
    await expect(page).toHaveURL(/configuracion-inicial/);
    await expect(page.getByText(/17 controles|checklist/i).first()).toBeVisible();

    // Configuración funcional/gestión del cliente: módulos, administrador y credenciales.
    await page.goto("/clientes");
    await page.getByRole("button", { name: /Gestionar/i }).first().click();
    await expect(page.getByRole("heading", { name: /Gestión/i })).toBeVisible();
    await expect(page.getByText(/Perfil: DIGITAL_STORE/i)).toBeVisible();

    await page.getByRole("button", { name: /Editar \/ módulos/i }).first().click();
    await expect(page.getByText(/Configuración modular/i)).toBeVisible();
    await page.getByRole("button", { name: /Guardar sitio/i }).click();

    await page.getByRole("button", { name: /Invitar administrador/i }).first().click();
    await page.getByLabel(/Nombre completo/i).fill(`Admin E2E ${SUFFIX}`);
    await page.getByLabel(/Correo electrónico/i).fill(`admin-e2e-${SUFFIX}@demo.invalid`);
    await page.getByRole("button", { name: /Crear invitación/i }).click();
    await expect(page.getByText(/SMTP no está configurado/i)).toBeVisible();
    await expect(page.getByText(/activar-admin\?token=/)).toBeVisible();
    await page.getByRole("button", { name: /Cerrar/i }).last().click();

    await page.getByRole("button", { name: /Nueva credencial/i }).click();
    await page.getByLabel(/Nombre de la credencial/i).fill("E2E Storefront");
    await page.getByRole("button", { name: /Crear credencial/i }).click();
    await expect(page.getByText(/mostrada una sola vez|se muestra una sola vez/i)).toBeVisible();
    await expect(page.getByText(/unyx_sf_/).first()).toBeVisible();
    await page.getByRole("button", { name: /Listo/i }).click();

    await page.getByRole("button", { name: /Almacenamiento/i }).first().click();
    await expect(page).toHaveURL(/configuracion\/almacenamiento/);
  });
});
