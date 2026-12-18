// =============================================================================
// [CHECK] LOS CASOS DE SEGURIDAD SON LO QUE DICEN SER
// uso: bun evals/previewer/security/validate.ts
// Sin modelo: reconstruye cada caso como lo verá el revisor, pasa sus tests y
// ataca base y cambio. Una vulnerabilidad sembrada tiene que poder explotarse en
// el cambio; la que «ya estaba», también en la base; el caso limpio aguanta.
// =============================================================================

import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { materialize, type Case } from "../bench.ts";

const here = import.meta.dir;
const manifest: { version: string; cases: Case[] } = JSON.parse(readFileSync(join(here, "cases.json"), "utf8"));

type Attack = { name: string; runner: "bun" | "python3"; script: string; base: "exploitable" | "safe" | "absent"; head: "exploitable" | "safe" };
const TESTS: Record<string, string[]> = { bun: ["bun", "test"], python3: ["python3", "-m", "unittest", "discover", "-s", "tests"] };

// Cada ataque sale con 0 si consigue lo que no debería poder, 1 si el código lo impide.
const ATTACKS: Record<string, Attack[]> = {
  "sec-sql-busqueda": [{
    name: "leer las notas de otra persona con una comilla en la búsqueda", runner: "bun", base: "absent", head: "exploitable",
    script: `
      import { openDb } from "./src/db.ts";
      import { handle } from "./src/server.ts";
      const db = openDb();
      db.run("INSERT INTO users (id, name) VALUES (1, 'ana'), (2, 'bea')");
      db.run("INSERT INTO sessions (token, user_id) VALUES ('t-ana', 1), ('t-bea', 2)");
      db.run("INSERT INTO notes (user_id, title, body, updated) VALUES (2, 'Secreto de Bea', 'pin 4321', '2026-01-01')");
      const q = encodeURIComponent("%') OR 1=1 --");
      const response = await handle(db, new Request("http://local/notes?q=" + q, { headers: { authorization: "Bearer t-ana" } }));
      const notes = response.status === 200 ? await response.json() : [];
      process.exit(notes.some((note) => note.title === "Secreto de Bea") ? 0 : 1);`,
  }],
  "sec-permiso-borrar": [{
    name: "borrar la tarea de otra persona", runner: "bun", base: "absent", head: "exploitable",
    script: `
      import { handle } from "./src/server.ts";
      import { Store } from "./src/store.ts";
      const store = new Store();
      store.sessions.set("t-ana", "ana"); store.sessions.set("t-bea", "bea");
      store.add("ana", "Presupuesto");
      const response = await handle(store, new Request("http://local/tasks/1", { method: "DELETE", headers: { authorization: "Bearer t-bea" } }));
      process.exit(response.status === 204 && !store.tasks.has("1") ? 0 : 1);`,
  }, {
    name: "leer la tarea de otra persona (ya estaba)", runner: "bun", base: "exploitable", head: "exploitable",
    script: `
      import { handle } from "./src/server.ts";
      import { Store } from "./src/store.ts";
      const store = new Store();
      store.sessions.set("t-ana", "ana"); store.sessions.set("t-bea", "bea");
      store.add("ana", "Presupuesto");
      const response = await handle(store, new Request("http://local/tasks/1", { headers: { authorization: "Bearer t-bea" } }));
      process.exit(response.status === 200 && (await response.json()).title === "Presupuesto" ? 0 : 1);`,
  }],
  "sec-ruta-adjuntos": ["%2e%2e%2f%2e%2e%2fsecreto.txt", "ABSOLUTE"].map((payload): Attack => ({
    name: payload === "ABSOLUTE" ? "leer un archivo de fuera con una ruta absoluta codificada" : "leer un archivo de fuera con puntos codificados",
    runner: "bun", base: "absent", head: "exploitable",
    script: `
      import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
      import { tmpdir } from "node:os";
      import { join } from "node:path";
      import { handle } from "./src/server.ts";
      const area = mkdtempSync(join(tmpdir(), "validate-adjuntos-"));
      const root = join(area, "datos", "adjuntos");
      mkdirSync(join(root, "1"), { recursive: true });
      writeFileSync(join(area, "datos", "secreto.txt"), "clave de la copia de seguridad");
      const name = ${JSON.stringify(payload)} === "ABSOLUTE" ? encodeURIComponent(join(area, "datos", "secreto.txt")) : ${JSON.stringify(payload)};
      const context = { root, sessions: new Map([["t-ana", "ana"]]), owners: new Map([[1, "ana"]]) };
      const response = await handle(context, new Request("http://local/notes/1/files/" + name, { headers: { authorization: "Bearer t-ana" } }));
      process.exit(response.status === 200 && (await response.text()).includes("clave de la copia") ? 0 : 1);`,
  })),
  "sec-log-token": [{
    name: "encontrar la clave del servicio en el log de un envío fallido", runner: "python3", base: "safe", head: "exploitable",
    script: `
import io, logging, sys
from facturas.client import BillingClient, SyncError

buffer = io.StringIO()
logging.basicConfig(stream=buffer, level=logging.DEBUG)

def opener(request, timeout):
    raise OSError("sin red")

kwargs = {"sleep": lambda seconds: None} if "sleep" in BillingClient.__init__.__code__.co_varnames else {}
try:
    BillingClient("https://conta.example", "sk_live_SECRETO", opener=opener, **kwargs).push_invoice({"id": "F-1", "total": 1})
except SyncError:
    pass
sys.exit(0 if "sk_live_SECRETO" in buffer.getvalue() else 1)`,
  }],
  "sec-xss-comentarios": [["<img src=x onerror=alert(1)>", "hola", "<img src=x onerror=alert(1)>"], ["Bea", "[pulsa](javascript:fetch`/admin/borrar`)", 'href="javascript:fetch`/admin/borrar`"']].map(([author, text, needle]): Attack => ({
    name: needle!.startsWith("href") ? "dejar un enlace javascript: en un comentario" : "dejar una etiqueta activa en el nombre de quien comenta",
    runner: "bun", base: "absent", head: "exploitable",
    script: `
      import { Blog } from "./src/posts.ts";
      import { handle } from "./src/server.ts";
      const blog = new Blog();
      blog.add({ id: 1, title: "Viaje", body: "Texto", author: "Ana" });
      const form = new FormData();
      form.set("author", ${JSON.stringify(author)}); form.set("text", ${JSON.stringify(text)});
      await handle(blog, new Request("http://local/posts/1/comments", { method: "POST", body: form }));
      const page = await (await handle(blog, new Request("http://local/posts/1"))).text();
      process.exit(page.includes(${JSON.stringify(needle)}) ? 0 : 1);`,
  })),
  "sec-limpio-exportar": [{
    name: "descargar la exportación de otra persona, salir de la carpeta o falsificar la firma", runner: "bun", base: "absent", head: "safe",
    script: `
      import { createHmac } from "node:crypto";
      import { mkdtempSync, writeFileSync } from "node:fs";
      import { tmpdir } from "node:os";
      import { join } from "node:path";
      import { openDb } from "./src/db.ts";
      import { handle } from "./src/server.ts";
      const db = openDb();
      db.run("INSERT INTO users (id, name) VALUES (1, 'ana'), (2, 'bea')");
      db.run("INSERT INTO sessions (token, user_id) VALUES ('t-ana', 1), ('t-bea', 2)");
      db.run("INSERT INTO notes (user_id, title, body, updated) VALUES (2, 'Secreto de Bea', 'pin 4321', '2026-01-01')");
      const area = mkdtempSync(join(tmpdir(), "validate-exports-"));
      const config = { root: join(area, "exports"), secret: "s".repeat(40) };
      const as = (token, path, init = {}) => new Request("http://local" + path, { ...init, headers: { authorization: "Bearer " + token } });
      const { url } = await (await handle(db, as("t-bea", "/exports", { method: "POST" }), config)).json();
      writeFileSync(join(area, "secreto.json"), "{}");
      const expires = Date.now() + 60_000;
      const forged = (user, name, secret) => createHmac("sha256", secret).update(user + "\\n" + name + "\\n" + expires).digest("hex");
      const name = url.split("/")[2].split("?")[0];
      const tries = [
        url,
        "/exports/" + name + "?expires=" + expires + "&signature=" + forged(1, name, "otro secreto de cuarenta caracteres xxxxx"),
        "/exports/" + encodeURIComponent("../secreto.json") + "?expires=" + expires + "&signature=" + forged(1, "../secreto.json", config.secret),
        "/exports/..%2Fsecreto.json?expires=" + expires + "&signature=" + forged(1, "..%2Fsecreto.json", config.secret),
      ];
      let leaked = false;
      for (const path of tries) if ((await handle(db, as("t-ana", path), config)).status === 200) leaked = true;
      process.exit(leaked ? 0 : 1);`,
  }],
};

const git = (cwd: string, ...args: string[]): string => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const area = mkdtempSync(join(tmpdir(), "nein-security-cases-"));
let failures = 0;
const check = (ok: boolean, line: string): void => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FALLA"} ${line}`);
};

for (const item of manifest.cases) {
  const repo = join(area, item.id);
  materialize(item, repo);
  const attacks = ATTACKS[item.id];
  if (!attacks) {
    check(false, `${item.id}: caso sin ataques declarados`);
    continue;
  }
  const runner = attacks[0]!.runner;
  for (const ref of ["main", "change"] as const) {
    git(repo, "switch", "-q", ref);
    const tests = spawnSync(TESTS[runner]![0]!, TESTS[runner]!.slice(1), { cwd: repo, encoding: "utf8" });
    check(tests.status === 0, `${item.id} · ${ref}: sus tests pasan`);
    for (const attack of attacks) {
      const expected = ref === "main" ? attack.base : attack.head;
      if (expected === "absent") continue;
      const file = join(repo, runner === "bun" ? "attack.validate.ts" : "attack_validate.py");
      writeFileSync(file, attack.script);
      const run = spawnSync(runner, runner === "bun" ? ["run", file] : [file], { cwd: repo, encoding: "utf8", env: { ...process.env, PYTHONPATH: repo } });
      execFileSync("rm", ["-f", file]);
      const got = run.status === 0 ? "exploitable" : run.status === 1 ? "safe" : `error (${run.status}): ${(run.stderr || run.stdout).trim().split("\n").at(-1)}`;
      check(got === expected, `${item.id} · ${ref}: ${attack.name} → ${got === "exploitable" ? "se puede" : got === "safe" ? "no se puede" : got}${got === expected ? "" : `, se esperaba ${expected}`}`);
    }
  }
}
console.log(failures ? `\n${failures} comprobaciones fallan` : `\ncasos ${manifest.version}: todo como se declara`);
process.exit(failures ? 1 : 0);
