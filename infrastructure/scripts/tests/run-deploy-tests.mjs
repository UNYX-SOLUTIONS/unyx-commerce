#!/usr/bin/env node
// Ejecuta las pruebas de scripts de despliegue localizando un intérprete Bash.
// En Linux/macOS/CI usa `bash`; en Windows busca Git Bash instalado.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(__dirname, "deploy-scripts.test.sh");
const candidates = [
  process.env.BASH_BIN,
  "bash",
  "C:\\Program Files\\Git\\bin\\bash.exe",
  "C:\\Program Files\\Git\\usr\\bin\\bash.exe",
  path.join(process.env.LOCALAPPDATA || "", "Programs", "Git", "bin", "bash.exe"),
  path.join(process.env.LOCALAPPDATA || "", "Programs", "Git", "usr", "bin", "bash.exe"),
].filter(Boolean);

let bash = null;
for (const candidate of candidates) {
  if (candidate !== "bash" && !existsSync(candidate)) continue;
  const probe = spawnSync(candidate, ["--version"], { encoding: "utf8" });
  if (probe.status === 0) { bash = candidate; break; }
}
if (!bash) {
  console.error("ERROR: no se encontró Bash para ejecutar infrastructure/scripts/tests/deploy-scripts.test.sh. Define BASH_BIN.");
  process.exit(1);
}
console.log(`Bash: ${bash}`);
const result = spawnSync(bash, [script], { stdio: "inherit", env: process.env });
process.exit(result.status ?? 1);
