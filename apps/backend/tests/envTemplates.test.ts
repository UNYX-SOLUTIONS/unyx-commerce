import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(process.cwd(), "../..");

function parseTemplate(file: string): Record<string, string> {
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  const values: Record<string, string> = {};
  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (!match) throw new Error(`${file}:${index + 1} formato inválido`);
    const key = match[1]!;
    let value = match[2]!;
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    } else if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
      value = value.slice(1, -1);
    } else if (/[\s()$`;&|<>"']/.test(value)) {
      throw new Error(`${file}:${index + 1} ${key} contiene caracteres especiales sin comillas`);
    }
    values[key] = value;
  });
  return values;
}

const REQUIRED_COMMON = [
  "APP_ENV", "NODE_ENV", "INSTANCE_NAME", "COMPOSE_PROJECT_NAME", "POSTGRES_DB", "POSTGRES_USER", "POSTGRES_PASSWORD",
  "JWT_SECRET", "PAYMENT_ENCRYPTION_KEY", "ADMIN_DOMAIN", "API_DOMAIN", "CORS_ORIGIN", "STOREFRONT_DOMAIN",
  "STOREFRONT_ALLOWED_ORIGINS", "STOREFRONT_PUBLIC_URL", "TRAEFIK_NETWORK", "TRAEFIK_ENTRYPOINT", "TRAEFIK_CERTRESOLVER",
  "STORAGE_PROVIDER", "STORAGE_S3_ENDPOINT", "STORAGE_S3_REGION", "STORAGE_S3_BUCKET", "STORAGE_S3_ACCESS_KEY",
  "STORAGE_S3_SECRET_KEY", "STORAGE_S3_FORCE_PATH_STYLE", "STORAGE_S3_PREFIX", "UNYX_STORAGE_API_URL", "UNYX_STORAGE_API_KEY",
  "UNYX_STORAGE_TIMEOUT_MS", "VITE_API_URL", "VITE_APP_NAME", "VITE_PAO_PREVIEW_URL",
];
const REQUIRED_VPS = [...REQUIRED_COMMON, "TRAEFIK_NETWORK", "TRAEFIK_ENTRYPOINT", "TRAEFIK_CERTRESOLVER", "UNYX_COMMERCE_IMAGE_TAG", "WORKER_HEALTH_MAX_AGE_SECONDS"];

describe("Fase 9A.2 - plantillas ENV compatibles con Bash, Compose y servicios", () => {
  it("las plantillas de staging/producción/desarrollo son parseables de forma segura y completas", () => {
    for (const tpl of [".env.staging.example", ".env.production.example"]) {
      const values = parseTemplate(path.join(root, tpl));
      for (const key of REQUIRED_VPS) expect(values[key], `${tpl} debe incluir ${key}`).toBeDefined();
      expect(values.STORAGE_PROVIDER).toBe("local");
      expect(values.UNYX_STORAGE_API_URL).toBe("https://storage-api.unyxsolutions.com");
    }
    const staging = parseTemplate(path.join(root, ".env.staging.example"));
    expect(staging.TRAEFIK_NETWORK).toBe("traefik");
    expect(staging.TRAEFIK_ENTRYPOINT).toBe("websecure");
    expect(staging.TRAEFIK_CERTRESOLVER).toBe("letsencrypt");
    expect(staging.ADMIN_DOMAIN).toBe("dev.commerce.unyxsolutions.com");
    expect(staging.API_DOMAIN).toBe("api.dev.commerce.unyxsolutions.com");
    expect(staging.CORS_ORIGIN).toBe("https://dev.commerce.unyxsolutions.com");
    expect(staging.VITE_APP_NAME).toBe("UNYX Commerce (Dev)");
    expect(staging.PAYMENTS_SANDBOX_ENABLED).toBe("true");
    const production = parseTemplate(path.join(root, ".env.production.example"));
    expect(production.ADMIN_DOMAIN).toBe("commerce.unyxsolutions.com");
    expect(production.API_DOMAIN).toBe("api.commerce.unyxsolutions.com");
    expect(production.PAYMENTS_SANDBOX_ENABLED).toBe("false");
    expect(production.NOTIFICATIONS_SANDBOX_ENABLED).toBe("false");
    const dev = parseTemplate(path.join(root, ".env.development.example"));
    for (const key of ["COMPOSE_PROJECT_NAME", "INSTANCE_NAME", "TRAEFIK_NETWORK", "WORKER_HEALTH_MAX_AGE_SECONDS", "VITE_API_URL", "VITE_APP_NAME", "UNYX_STORAGE_TIMEOUT_MS"]) expect(dev[key], `.env.development.example debe incluir ${key}`).toBeDefined();
    expect(dev.VITE_APP_NAME).toBe("UNYX Commerce (Dev)");
    // Plantillas frontend/backend también compatibles con comillas.
    for (const tpl of ["apps/backend/.env.example", "apps/frontend/.env.example", ".env.example"]) parseTemplate(path.join(root, tpl));
  });

  it("no contiene credenciales reales ni defaults inseguros en plantillas", () => {
    for (const tpl of [".env.staging.example", ".env.production.example", ".env.development.example"]) {
      const text = fs.readFileSync(path.join(root, tpl), "utf8");
      expect(text).not.toMatch(/DevSuperAdmin2026!|DevPaoAdmin2026!|AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY|sk_live_[A-Za-z0-9]+/);
      expect(text).not.toMatch(/^\s*(?:[A-Z][A-Z0-9_]*)=(?!CHANGE_THIS|$)[^#\n]*unyx_[a-z0-9]{16,}/mi);
    }
  });

  it("Compose comparte variables comunes backend/worker (incluido CORS_ORIGIN) y usa Node directo sin pnpm", () => {
    const compose = fs.readFileSync(path.join(root, "docker-compose.yml"), "utf8").replace(/\r\n/g, "\n");
    const anchorMatch = /x-app-env: &app-env([\s\S]*?)\n\nservices:/.exec(compose);
    expect(anchorMatch).toBeTruthy();
    const anchor = anchorMatch![1]!;
    const envSource = fs.readFileSync(path.join(root, "apps/backend/src/config/env.ts"), "utf8").replace(/\r\n/g, "\n");
    const schemaKeys = [...envSource.matchAll(/^\s{2}([A-Z][A-Z0-9_]+):/gm)].map((match) => match[1]!);
    expect(schemaKeys.length).toBeGreaterThan(25);
    for (const key of schemaKeys) {
      if (key === "PORT" || key === "WORKER_POLL_MS") continue;
      expect(anchor, `falta ${key} en x-app-env y backend/worker podrían divergir`).toContain(`${key}:`);
    }
    for (const key of ["NODE_ENV", "APP_ENV", "CORS_ORIGIN", "JWT_SECRET", "PAYMENT_ENCRYPTION_KEY", "ADMIN_DOMAIN", "API_DOMAIN", "STOREFRONT_ALLOWED_ORIGINS", "DATABASE_URL", "STORAGE_PROVIDER", "UNYX_STORAGE_API_URL"]) {
      expect(anchor).toContain(`${key}:`);
    }
    const backendBlock = /^ {2}backend:\n([\s\S]*?)^ {2}worker:/m.exec(compose)?.[1] ?? "";
    const workerBlock = /^ {2}worker:\n([\s\S]*?)^ {2}postgres:/m.exec(compose)?.[1] ?? "";
    expect(backendBlock).toContain("<<: *app-env");
    expect(workerBlock).toContain("<<: *app-env");
    expect(workerBlock).toContain('command: ["node", "apps/backend/dist/worker/notification.worker.js"]');
    expect(workerBlock).not.toMatch(/pnpm\s/);
    const dockerfile = fs.readFileSync(path.join(root, "apps/backend/Dockerfile"), "utf8").replace(/\r\n/g, "\n");
    expect(dockerfile).toContain('CMD ["node", "apps/backend/dist/server.js"]');
    expect(dockerfile).not.toMatch(/CMD .*pnpm/);
  });

  it("scripts usan lectura segura de ENV (sin source) y Prisma CLI por Node directo", () => {
    const dir = path.join(root, "infrastructure/scripts");
    const scripts = fs.readdirSync(dir).filter((name) => name.endsWith(".sh"));
    for (const name of scripts) {
      const text = fs.readFileSync(path.join(dir, name), "utf8").replace(/\r\n/g, "\n");
      expect(text, `${name} no debe hacer source de ENV`).not.toMatch(/\bsource\s+"\$ENV_FILE"/);
      expect(text, `${name} no debe invocar pnpm en runtime`).not.toMatch(/pnpm\s+--filter/);
    }
    for (const script of ["install-vps.sh", "update-git.sh", "preflight-vps.sh", "backup-full.sh"]) {
      const text = fs.readFileSync(path.join(dir, script), "utf8").replace(/\r\n/g, "\n");
      expect(text).toContain("_env.sh");
      expect(text).toContain("load_env_file");
    }
    const migrate = fs.readFileSync(path.join(dir, "migrate.sh"), "utf8").replace(/\r\n/g, "\n");
    expect(migrate).toContain("apps/backend/node_modules/prisma/build/index.js");
    expect(migrate).toContain("migrate deploy");
    expect(migrate).toContain("validate-env.sh");
    const update = fs.readFileSync(path.join(dir, "update-git.sh"), "utf8").replace(/\r\n/g, "\n");
    expect(update).not.toContain("bootstrap-admin.js");
    expect(update).not.toContain("prisma:seed");
    const install = fs.readFileSync(path.join(dir, "install-vps.sh"), "utf8").replace(/\r\n/g, "\n");
    expect(install).not.toContain("prisma:seed");
    expect(install).not.toContain("bootstrap-admin.js --confirm\">/dev/null");
    expect(install).toContain("bootstrap-admin.js --check");
    expect(install).toContain("run --rm --no-deps -it backend node apps/backend/dist/cli/bootstrap-admin.js --confirm");
    expect(install).toContain("validate-env.sh");
  });
});
