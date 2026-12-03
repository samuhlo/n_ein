// [CHECK] Abrir el revisor delega en el launcher de Go: sin terminal, su línea vuelve tal cual.
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { launcherBin, openReviewer } from "../previewer/src/launcher.ts";

const root = resolve(import.meta.dir, "..");
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "nein-previewer-open-")));
const calls = join(scratch, "calls.log");
const fake = join(scratch, "n-ein");
writeFileSync(fake, `#!/bin/sh\nprintf '%s\\n' "$@" > "${calls}"\necho '// 003 REVISOR · abierto en la pestaña «revisor · demo/feat/clip» de Herdr'\nexit "\${FAKE_EXIT:-0}"\n`);
chmodSync(fake, 0o755);
process.env.N_EIN_LAUNCHER_BIN = fake;

assert.equal(launcherBin(root), fake, "N_EIN_LAUNCHER_BIN manda");
{
  const opened = openReviewer(root, "/repo/demo", { chain: "serie" });
  assert.deepEqual(opened, { inPlace: false, ok: true, message: "// 003 REVISOR · abierto en la pestaña «revisor · demo/feat/clip» de Herdr" });
  assert.deepEqual(readFileSync(calls, "utf8").trim().split("\n"), ["--root", root, "--project", "/repo/demo", "previewer", "open", "--chain", "serie"]);
}

// El verbo `open` sin terminal (Pi, Claude, el agente) imprime la línea del launcher y su código.
{
  const run = spawnSync(join(root, "bin/n-ein-previewer"), ["open", "--project", "/repo/demo"], { encoding: "utf8", env: { ...process.env, FAKE_EXIT: "1" } });
  assert.equal(run.status, 1, "sin revisiones el código sigue siendo 1");
  assert.equal(run.stdout.trim(), "// 003 REVISOR · abierto en la pestaña «revisor · demo/feat/clip» de Herdr");
  assert.deepEqual(readFileSync(calls, "utf8").trim().split("\n"), ["--root", root, "--project", "/repo/demo", "previewer", "open"]);
}

// Sin launcher en el paquete se dice cómo abrirlo, sin fallar en silencio.
{
  process.env.N_EIN_LAUNCHER_BIN = join(scratch, "no-existe");
  const opened = openReviewer(root, "/repo/demo");
  assert.equal(opened.ok, false);
  assert.match(opened.message, /nein previewer/);
}

console.log("previewer open: OK");
