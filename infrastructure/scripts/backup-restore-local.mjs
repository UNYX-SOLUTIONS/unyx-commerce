/**
 * Prueba local de respaldo y restauración en una base independiente.
 * - Respalda todas las tablas públicas (excepto _prisma_migrations), media y archivos privados.
 * - Verifica checksums SHA-256 y listado de archivos.
 * - Crea una base temporal, aplica migraciones Prisma y restaura los datos allí.
 * - Nunca modifica la base principal; elimina la base temporal al finalizar.
 * No agrega dependencias: usa el cliente Prisma ya instalado.
 *
 * Uso: node infrastructure/scripts/backup-restore-local.mjs
 */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { PrismaClient } = require(path.join(rootDir, "apps/backend/node_modules/@prisma/client"));

function readEnv(file) {
  const map = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match) map[match[1]] = match[2];
  }
  return map;
}
const env = readEnv(path.join(rootDir, "apps/backend/.env"));
const mainUrl = new URL(env.DATABASE_URL);
const mainDbName = mainUrl.pathname.replace(/^\//, "");
const timestamp = new Date().toISOString().replace(/[-:.]/g, "");
const backupDir = path.join(rootDir, "backups", `local_${timestamp}`);
const mediaDir = path.join(rootDir, "apps/backend/uploads");
const privateDir = path.join(rootDir, "apps/backend/private_uploads");
fs.mkdirSync(backupDir, { recursive: true });
for (const dir of [mediaDir, privateDir]) fs.mkdirSync(dir, { recursive: true });

function sha256File(file) {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}
function normalize(value) {
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  return value;
}
function quoteIdent(name) {
  return `"${name.replace(/"/g, '""')}"`;
}
function sqlLiteral(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return `ARRAY[${value.map(sqlLiteral).join(",")}]::text[]`;
  if (typeof value === "object") return `${sqlLiteral(JSON.stringify(value))}::jsonb`;
  return `'${String(value).replace(/'/g, "''")}'`;
}

const main = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
const tables = (await main.$queryRawUnsafe(`
  SELECT table_name FROM information_schema.tables
  WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'
  ORDER BY table_name
`)).map((row) => row.table_name);

const schemaInfo = {};
const dump = { timestamp, sourceDatabase: mainDbName, tables: {} };
for (const table of tables) {
  const columns = await main.$queryRawUnsafe(`
    SELECT column_name, data_type, udt_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position
  `, table);
  schemaInfo[table] = columns;
  const rows = await main.$queryRawUnsafe(`SELECT * FROM ${quoteIdent(table)}`);
  dump.tables[table] = rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, normalize(value)])));
}
const mainCountsBefore = Object.fromEntries(tables.map((table) => [table, dump.tables[table].length]));
fs.writeFileSync(path.join(backupDir, "database.json"), JSON.stringify({ schema: schemaInfo, dump }, null, 0));

for (const [archive, sourceDir] of [["uploads.tar.gz", mediaDir], ["private_uploads.tar.gz", privateDir]]) {
  const result = spawnSync("tar", ["-czf", path.join(backupDir, archive), "-C", sourceDir, "."], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`No se pudo crear ${archive}: ${result.stderr}`);
}
const manifest = {
  timestamp,
  sourceDatabase: mainDbName,
  type: "local-logical-restore-test",
  files: Object.fromEntries(["database.json", "uploads.tar.gz", "private_uploads.tar.gz"].map((file) => [file, { sha256: sha256File(path.join(backupDir, file)), bytes: fs.statSync(path.join(backupDir, file)).size }])),
  tableCounts: mainCountsBefore,
  excludedTables: ["_prisma_migrations"],
  note: "Respaldo lógico local para prueba de restauración; en VPS se usan pg_dump/pg_restore mediante backup-full.sh/restore-backup.sh.",
};
fs.writeFileSync(path.join(backupDir, "manifest.json"), JSON.stringify(manifest, null, 2));

// Verificación de integridad
for (const [file, info] of Object.entries(manifest.files)) {
  const actual = sha256File(path.join(backupDir, file));
  if (actual !== info.sha256) throw new Error(`Checksum inválido para ${file}`);
}
for (const archive of ["uploads.tar.gz", "private_uploads.tar.gz"]) {
  const list = spawnSync("tar", ["-tzf", path.join(backupDir, archive)], { encoding: "utf8" });
  if (list.status !== 0) throw new Error(`Archivo tar inválido: ${archive}`);
}

// Restauración en base temporal independiente
const restoreDbName = `unyx_restore_test_${timestamp}`.toLowerCase();
await main.$executeRawUnsafe(`CREATE DATABASE ${quoteIdent(restoreDbName)}`);
const restoreUrl = new URL(env.DATABASE_URL);
restoreUrl.pathname = `/${restoreDbName}`;

const migrate = spawnSync("pnpm", ["--filter", "@unyx-commerce/backend", "prisma:deploy"], {
  cwd: rootDir,
  env: { ...process.env, ...env, DATABASE_URL: restoreUrl.toString() },
  encoding: "utf8",
  shell: true,
});
if (migrate.status !== 0) {
  await main.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${quoteIdent(restoreDbName)}`);
  throw new Error(`Fallo aplicando migraciones a base temporal: ${migrate.stdout}\n${migrate.stderr}`);
}

const restoreClient = new PrismaClient({ datasourceUrl: restoreUrl.toString() });
try {
  await restoreClient.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
    for (const table of tables) {
      const columns = schemaInfo[table];
      for (const row of dump.tables[table]) {
        const colSql = columns.map((column) => {
          const value = row[column.column_name];
          if (value === null || value === undefined) return "NULL";
          if (["json", "jsonb"].includes(column.data_type)) return `${sqlLiteral(JSON.stringify(value))}::${column.data_type}`;
          if (column.data_type === "ARRAY") {
            const elementType = column.udt_name.replace(/^_/, "");
            return `${sqlLiteral(value)}::${quoteIdent(elementType)}[]`;
          }
          return sqlLiteral(value);
        });
        await tx.$executeRawUnsafe(`INSERT INTO ${quoteIdent(table)} (${columns.map((c) => quoteIdent(c.column_name)).join(", ")}) VALUES (${colSql.join(", ")})`);
      }
    }
  }, { timeout: 120000 });
  const restoredCounts = {};
  for (const table of tables) {
    const result = await restoreClient.$queryRawUnsafe(`SELECT count(*)::int AS count FROM ${quoteIdent(table)}`);
    restoredCounts[table] = Number(result[0].count);
  }
  const mismatches = tables.filter((table) => restoredCounts[table] !== mainCountsBefore[table]);
  await restoreClient.$disconnect();

  // Verificar que la base principal no cambió
  for (const table of tables) {
    const result = await main.$queryRawUnsafe(`SELECT count(*)::int AS count FROM ${quoteIdent(table)}`);
    if (Number(result[0].count) !== mainCountsBefore[table]) mismatches.push(`${table} (principal cambió)`);
  }
  await main.$executeRawUnsafe(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`, restoreDbName);
  await main.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${quoteIdent(restoreDbName)}`);
  await main.$disconnect();

  const result = {
    timestamp,
    backupDir,
    backupFiles: manifest.files,
    database: mainDbName,
    temporaryDatabase: restoreDbName,
    droppedTemporaryDatabase: true,
    restoredTables: tables.length,
    tableRowCounts: restoredCounts,
    mismatches,
    integrityVerified: true,
    mainDatabaseUnchanged: mismatches.length === 0,
    passed: mismatches.length === 0,
  };
  fs.mkdirSync(path.join(rootDir, "docs/evidence"), { recursive: true });
  fs.writeFileSync(path.join(rootDir, "docs/evidence/phase8_1-restore-test.json"), JSON.stringify(result, null, 2));
  if (!result.passed) {
    console.error("Restauración con diferencias:", mismatches);
    process.exit(1);
  }
  console.log(`Restauración local verificada: ${tables.length} tablas, base temporal ${restoreDbName} eliminada, base principal intacta.`);
  console.log("Evidencia: docs/evidence/phase8_1-restore-test.json");
} catch (error) {
  await restoreClient.$disconnect().catch(() => undefined);
  await main.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${quoteIdent(restoreDbName)}`).catch(() => undefined);
  await main.$disconnect().catch(() => undefined);
  throw error;
}
