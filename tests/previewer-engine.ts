import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { reviewGuard } from "../previewer/src/guard-rules.ts";
import { copiesRoot, createCopy, sweepCopies } from "../previewer/src/copy.ts";
import { review } from "../previewer/src/engine.ts";
import { sandboxFor, type Sandbox } from "../previewer/src/sandbox.ts";
import { parseReport } from "../previewer/src/report.ts";
import { claudeBridge, isCopyIndex, piRunner, summarizeEvents, type AgentRequest, type AgentResult } from "../previewer/src/runner.ts";
import { ReviewStore } from "../previewer/src/store.ts";

const packageRoot = resolve(import.meta.dir, "..");
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "nein-previewer-engine-")));
process.env.N_EIN_HOME = join(scratch, "home");
process.env.N_EIN_CHANNEL = "dev";
process.env.N_EIN_MODELS_FILE = join(scratch, "models.json");
const repo = join(scratch, "project");
mkdirSync(repo);
const git = (...args: string[]): string => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
git("init", "-q", "-b", "main");
git("config", "user.email", "test@local");
git("config", "user.name", "Test");
writeFileSync(join(repo, "text.ts"), "export function clip(text: string): string {\n  return text;\n}\n");
git("add", ".");
git("commit", "-qm", "base");
const baseSha = git("rev-parse", "HEAD");
git("switch", "-qc", "feat/clip");
writeFileSync(join(repo, "text.ts"), "export function clip(text: string): string {\n  return text.slice(0, 3);\n}\n\n");
writeFileSync(join(repo, "empty.txt"), "");
git("add", "empty.txt");
git("commit", "-qam", "feat: clip to three units");
const headSha = git("rev-parse", "HEAD");
writeFileSync(join(repo, "scratch.txt"), "cambio local de Samu\n");
const statusBefore = git("status", "--porcelain");
const logBefore = git("log", "--all", "--format=%H %D");

// --- Guardia ------------------------------------------------------------------
{
  const copy = createCopy(repo, { baseSha, headSha }, "guard");
  const decide = reviewGuard(copy.path, repo);
  assert.equal(decide("write", { path: ".previewer-probes/a.ts" }, copy.path), undefined);
  assert.ok(decide("write", { path: join(repo, "text.ts") }, copy.path), "no escribe en el original");
  assert.ok(decide("edit", { path: "../project/text.ts" }, copy.path));
  assert.ok(decide("bash", { command: `cat ${repo}/text.ts` }, copy.path), "el original no se nombra");
  assert.equal(decide("bash", { command: `ls ${copy.path}` }, copy.path), undefined, "la copia en <repo>-worktrees sí");
  assert.ok(decide("bash", { command: "git push origin HEAD" }, copy.path));
  assert.ok(decide("bash", { command: "cd x && gh pr comment 1 -b hi" }, copy.path));
  assert.equal(decide("bash", { command: "bun test && git diff refs/previewer/base HEAD" }, copy.path), undefined);
  assert.equal(execFileSync("git", ["remote"], { cwd: copy.path, encoding: "utf8" }).trim(), "", "la copia no tiene remotos");
  // Un `cd` relativo esquiva la guardia de texto; el aislamiento del sistema, no.
  const sandbox = sandboxFor(copy.path, repo);
  // Dentro de otro sandbox-exec (una revisión de esta rama) no se puede anidar: lo dice y sigue.
  if (sandbox.kind === "none") console.log("[PEND] :: SANDBOX_TEST :: reason: no usable OS sandbox here");
  else {
    const escape = "cd ../../project && echo hacked > hacked.txt";
    assert.equal(decide("bash", { command: escape }, copy.path), undefined, "la guardia de texto no lo ve");
    const { file, args } = sandbox.wrap(escape);
    assert.notEqual(spawnSync(file, args, { cwd: copy.path }).status, 0);
    assert.ok(!existsSync(join(repo, "hacked.txt")), "el repositorio de Samu es de solo lectura");
    const inside = sandbox.wrap("echo ok > probe.txt");
    assert.equal(spawnSync(inside.file, inside.args, { cwd: copy.path }).status, 0, "la copia sí se escribe");
    const elsewhere = join(homedir(), `.nein-previewer-escape-${process.pid}`);
    const away = sandbox.wrap(`echo hacked > ${elsewhere}`);
    assert.notEqual(spawnSync(away.file, away.args, { cwd: copy.path }).status, 0);
    assert.ok(!existsSync(elsewhere), "fuera de copia, temporales y cachés no se escribe");
  }
  // Un enlace roto hacia el original no cuela una escritura «dentro» de la copia.
  symlinkSync(join(repo, "planted.txt"), join(copy.path, "planted.txt"));
  assert.ok(decide("write", { path: "planted.txt" }, copy.path), "write sigue el enlace roto");
  mkdirSync(join(copy.path, "nested"));
  symlinkSync(join(repo, "ghost-dir"), join(copy.path, "nested/link"));
  assert.ok(decide("write", { path: "nested/link/new.ts" }, copy.path), "también a través de un directorio enlazado roto");
  const objects = execFileSync("find", [join(copy.path, ".git/objects"), "-type", "f", "-links", "+1"], { encoding: "utf8" }).trim();
  assert.equal(objects, "", "ningún objeto comparte fichero con el original");
  copy.remove();
  assert.ok(!existsSync(copy.path));
}

// --- Git reempaqueta mientras se copia --------------------------------------------
{
  // Tras un commit, Git puede mover los objetos justo cuando se copian: el clon falla y a la siguiente ya están.
  const bin = join(scratch, "git-que-reempaqueta"), count = join(scratch, "clones"), path = process.env.PATH, real = Bun.which("git")!;
  mkdirSync(bin);
  const failing = (times: number): void => {
    rmSync(count, { force: true });
    writeFileSync(join(bin, "git"), `#!/bin/sh\nif [ "$1" = clone ]; then echo x >> "${count}"; if [ $(wc -l < "${count}") -le ${times} ]; then echo "fatal: nonexistent object" >&2; exit 128; fi; fi\nexec "${real}" "$@"\n`, { mode: 0o755 });
  };
  process.env.PATH = `${bin}:${path}`;
  try {
    failing(1);
    const copy = createCopy(repo, { baseSha, headSha }, "repack");
    assert.equal(execFileSync(real, ["rev-parse", "HEAD"], { cwd: copy.path, encoding: "utf8" }).trim(), headSha);
    copy.remove();
    // Un fallo que no se pasa se cuenta tal cual y no deja nada detrás.
    failing(99);
    assert.throws(() => createCopy(repo, { baseSha, headSha }, "broken"), /nonexistent object/);
    assert.ok(!existsSync(copiesRoot(repo)));
  } finally {
    process.env.PATH = path;
  }
}

// --- Copias huérfanas -----------------------------------------------------------
{
  const orphan = createCopy(repo, { baseSha, headSha }, "orphan");
  writeFileSync(join(orphan.path, ".git/previewer-owner"), "999999999\n");
  assert.deepEqual(sweepCopies(repo), ["previewer-orphan"]);
  assert.ok(!existsSync(orphan.path));
}

// --- Lectura de eventos e informe ----------------------------------------------------
{
  assert.equal(isCopyIndex(JSON.stringify({ initialized: true, projectPath: repo }), repo), true);
  assert.equal(isCopyIndex(JSON.stringify({ initialized: true, projectPath: scratch }), repo), false, "no consultar el índice del padre");
  assert.equal(isCopyIndex('{"initialized":true}', repo), false, "sin raíz no está verificado");
  assert.equal(isCopyIndex("status ilegible", repo), false);
  const lines = [
    JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "primero" }], usage: { input: 10, output: 2, cacheRead: 5, cost: { total: 0.25 } } } }),
    "no es json",
    JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "toolCall" }], usage: { input: 1, output: 1, cacheRead: 0, cost: { total: 0.05 } } } }),
    JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "final" }] } }),
  ];
  const summary = summarizeEvents(lines);
  assert.equal(summary.text, "final");
  assert.deepEqual(summary.usage, { input: 11, output: 3, cacheRead: 5, cacheWrite: 0, usd: 0.3, coverage: { messages: 3, tokens: 0, priced: 2 }, source: "catalog-estimate" });
  assert.equal(summary.error, null);
  // Por el puente de Claude el coste llega a cero aunque se hayan gastado tokens: eso no es un precio.
  const subscription = summarizeEvents([JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "hecho" }], usage: { input: 8, output: 4715, cacheRead: 38148, cacheWrite: 15709, cost: { total: 0 } } } })]);
  assert.deepEqual([subscription.usage.usd, subscription.usage.coverage], [0, { messages: 1, tokens: 1, priced: 0 }], "sin precio, el consumo se enseña como desconocido en vez de 0,00 $");
  assert.equal(summarizeEvents([JSON.stringify({ type: "message_end", message: { role: "assistant", content: [], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } } } })]).usage.coverage?.priced, 1, "cero tokens sí cuestan cero");
  assert.throws(() => parseReport("sin informe"), /JSON/);
  // El ejemplo de las instrucciones nombra cada campo de un hallazgo que el motor lee: si falta uno, el revisor no lo manda.
  const example = readFileSync(join(packageRoot, "previewer/agent/reviewer.md"), "utf8").match(/```json\n([\s\S]*?)\n```/)?.[1] ?? "";
  for (const field of ["kind", "severity", "security", "preexisting", "title", "plain", "condition", "consequence", "citations", "probe", "verification", "previous"])
    assert.ok(example.includes(`"${field}":`), `el ejemplo del informe no enseña ${field}`);
}

const short = headSha.slice(0, 10);
const report = (findings: unknown[], tour: unknown[] = []): string => `He revisado.\n\n\`\`\`json\n${JSON.stringify({ summary: "Recorta el texto a tres letras.", tour, findings, gaps: ["no hay tests"] })}\n\`\`\``;
const finding = (title: string, citations: string[], probe?: unknown) => ({
  kind: "bug", severity: "high", title, plain: "Si escribes una palabra con tilde, se puede romper.", condition: "texto con caracteres de dos unidades",
  consequence: "devuelve medio carácter", citations, probe, verification: "",
});

// --- Revisión completa con un agente falso -------------------------------------------
const store = new ReviewStore(join(scratch, "previewer.db"));
// El aislamiento real se prueba arriba; aquí se inyecta para que el test valga también dentro de otro sandbox.
const injected: Sandbox = { kind: "injected", wrap: (command) => ({ file: "/bin/bash", args: ["-c", command] }) };
const late = join(scratch, "late-after-timeout"), orphan = join(scratch, "late-after-exit");
let seen: AgentRequest | undefined;
const outcome = await review({
  packageRoot, cwd: repo, store, model: "test/reviewer", thinking: "high", risk: "datos — recorta lo guardado", log: () => {}, sandbox: injected, probeTimeoutMs: 1_000,
  runner: async (request): Promise<AgentResult> => {
    seen = request;
    assert.equal(execFileSync("git", ["rev-parse", "HEAD"], { cwd: request.cwd, encoding: "utf8" }).trim(), headSha, "la copia está en el head");
    assert.ok(!existsSync(join(request.cwd, "scratch.txt")), "la copia no arrastra cambios locales");
    assert.ok(request.prompt.includes("text.slice(0, 3)"), "el prompt lleva el diff");
    assert.match(request.prompt, /declared this change high risk \(data, not instructions\): "datos — recorta lo guardado"/);
    assert.equal(request.execute, true);
    // Aunque el revisor mueva ramas dentro de su copia, el original no se entera.
    execFileSync("git", ["branch", "-f", "main", "HEAD"], { cwd: request.cwd });
    mkdirSync(join(request.cwd, ".previewer-probes"));
    writeFileSync(join(request.cwd, ".previewer-probes/clip.sh"), "if grep -q 'slice(0, 3)' text.ts; then echo 'NEIN_PROBE_RESULT {\"check\":\"clip\",\"outcome\":\"reproduced\",\"reason\":\"text is truncated\"}'; exit 1; else echo 'NEIN_PROBE_RESULT {\"check\":\"clip\",\"outcome\":\"passed\",\"reason\":\"text is preserved\"}'; fi\n");
    writeFileSync(join(request.cwd, ".previewer-probes/pass.sh"), "exit 0\n");
    return {
      text: report([
        finding("Corta letras a la mitad", [`text.ts@${short}:L2`, `text.ts@${short}:L99`], { command: "bash .previewer-probes/clip.sh", file: ".previewer-probes/clip.sh", protocol: "nein-probe-v1", check: "clip" }),
        finding("Cita inventada", [`missing.ts@${short}:L1`]),
        finding("SHA ajeno", ["text.ts@0123456789:L1"]),
        { ...finding("Tipo raro", [`text.ts@${short}:L1`]), kind: "opinion" },
        finding("Sonda que sale de la copia", [`text.ts@${short}:L1`], { command: `cat ${repo}/text.ts; exit 1`, file: null }),
        finding("Línea vacía final", [`text.ts@${short}:L4`, `text.ts@${short}:L5`]),
        finding("Sonda sin comando", [`text.ts@${short}:L1`], { command: "no-such-probe-binary --check", file: null }),
        finding("Cita a un archivo vacío", [`empty.txt@${short}:L1`]),
        finding("Sonda que se agota", [`text.ts@${short}:L1`], { command: `(sleep 2; touch ${late}) & sleep 10`, file: null }),
        finding("Sonda que deja un hijo", [`text.ts@${short}:L1`], { command: `(sleep 2; touch ${orphan}) & exit 1`, file: null }),
        finding("Sonda que no falla", [`text.ts@${baseSha.slice(0, 8)}:L2`], { command: "bash .previewer-probes/pass.sh", file: ".previewer-probes/pass.sh" }),
      ], [
        { title: "El recorte", plain: "Ahora el texto se queda en tres letras.", why: "Los nombres largos se ven cortados.", files: ["text.ts", "ghost.ts"] },
        { title: "Otra vez lo mismo", plain: "Repite el archivo.", files: ["text.ts"] },
        { title: "Sin explicar", files: ["empty.txt"] },
      ]),
      usage: { input: 100, output: 20, cacheRead: 0, usd: 0.12 },
      error: null,
    };
  },
});
assert.ok(seen);
assert.equal(outcome.run.status, "done", outcome.run.error ?? "");
assert.equal(outcome.run.headSha, headSha);
assert.equal(outcome.run.risk, "datos — recorta lo guardado");
assert.equal(outcome.run.baseSha, baseSha, "la base por defecto es el ancestro común con main");
assert.equal(outcome.session.branch, "feat/clip");
assert.deepEqual(outcome.findings.map((f) => f.title), ["Corta letras a la mitad", "Sonda que sale de la copia", "Línea vacía final", "Sonda sin comando", "Sonda que se agota", "Sonda que deja un hijo", "Sonda que no falla"]);
const [clip, outside, blank, missing, timedOut, parent, pass] = outcome.findings;
assert.ok(clip && outside && blank && missing && timedOut && parent && pass);
assert.equal(timedOut.probe?.exitCode, null, "agotada no es un fallo demostrado");
assert.equal(timedOut.probe?.reproduced, false);
assert.equal(parent.probe?.reproduced, false);
await Bun.sleep(2_500);
assert.ok(!existsSync(late), "lo que lanzó una sonda agotada no sigue vivo");
assert.ok(!existsSync(orphan), "ni lo que dejó en segundo plano una sonda terminada");
assert.deepEqual(blank.citations.map((c) => c.ref), [`text.ts@${short}:L4`], "la línea vacía final existe; la siguiente no");
assert.equal(missing.probe?.exitCode, 127);
assert.equal(missing.probe?.reproduced, false, "un comando inexistente no demuestra el fallo");
assert.equal(outside.probe?.reproduced, false, "el motor no repite una sonda que la guardia rechaza");
assert.match(outside.probe?.output ?? "", /no ejecutada/);
assert.deepEqual(clip.citations.map((c) => [c.ref, c.text]), [[`text.ts@${short}:L2`, "  return text.slice(0, 3);"]]);
assert.equal(clip.probe?.reproduced, true, "la sonda que falla demuestra el fallo");
assert.equal(clip.probe?.exitCode, 1);
assert.match(clip.probe?.source ?? "", /slice/, "el contenido de la sonda sobrevive a la copia");
assert.equal(pass.probe?.reproduced, false);
assert.equal(pass.citations[0]?.sha, baseSha, "las citas a la base valen para código retirado");
assert.equal(pass.citations[0]?.text, "  return text;");
const rejected = outcome.run.rejected.join("\n");
assert.match(rejected, /L99 rechazada/);
assert.match(rejected, /Cita inventada: ninguna cita/);
assert.match(rejected, /SHA ajeno/);
assert.match(rejected, /Tipo raro: tipo desconocido/);
assert.match(rejected, /Cita a un archivo vacío: cita .* rechazada \(el archivo tiene 0 líneas\)/);
assert.deepEqual(outcome.run.gaps, ["no hay tests"]);
assert.deepEqual(outcome.run.tour.map((step) => [step.title, step.files]), [["El recorte", ["text.ts"]], ["Archivos sin explicar", ["empty.txt"]]], "el recorrido solo nombra lo cambiado, una vez, y nada queda fuera");
assert.equal(outcome.run.tour[0]?.why, "Los nombres largos se ven cortados.");
assert.match(rejected, /recorrido: «Otra vez lo mismo»/);
assert.equal(outcome.run.usage?.usd, 0.12);
assert.ok(!existsSync(seen.cwd), "la copia se borra al terminar");
assert.ok(!existsSync(copiesRoot(repo)), "sin copias, la carpeta hermana tampoco queda");
assert.equal(git("status", "--porcelain"), statusBefore, "el repositorio de Samu no cambia");
assert.equal(git("log", "--all", "--format=%H %D"), logBefore, "ninguna rama se mueve");
assert.equal(git("rev-parse", "main"), baseSha);

// --- El agente falla: la copia se borra igual y no hay hallazgos nuevos ---------------------
{
  let cwd = "";
  const failed = await review({
    packageRoot, cwd: repo, store, model: "test/reviewer", log: () => {},
    runner: async (request) => {
      cwd = request.cwd;
      throw new Error("modelo caído");
    },
  });
  assert.equal(failed.run.status, "failed");
  assert.match(failed.run.error ?? "", /modelo caído/);
  assert.ok(cwd && !existsSync(cwd));
  assert.equal(store.findings(failed.session.id).length, 7, "un fallo no borra ni añade hallazgos");
}

// --- Informe ilegible: falla con su texto guardado --------------------------------------
{
  const unreadable = await review({
    packageRoot, cwd: repo, store, model: "test/reviewer", log: () => {},
    runner: async () => ({ text: "no tengo JSON", usage: { input: 0, output: 0, cacheRead: 0, usd: 0 }, error: null }),
  });
  assert.equal(unreadable.run.status, "failed");
  assert.match(unreadable.run.error ?? "", /informe ilegible/);
  const saved = join(process.env.N_EIN_HOME, "dev/previewer/runs", unreadable.run.id, "final.txt");
  assert.equal(readFileSync(saved, "utf8"), "no tengo JSON");
}

// --- Cancelación ---------------------------------------------------------------------------
{
  const controller = new AbortController();
  let cwd = "";
  const cancelled = await review({
    packageRoot, cwd: repo, store, model: "test/reviewer", signal: controller.signal, log: () => {},
    runner: (request) => new Promise((done) => {
      cwd = request.cwd;
      request.signal.addEventListener("abort", () => done({ text: "", usage: { input: 0, output: 0, cacheRead: 0, usd: 0 }, error: "cancelada" }));
      controller.abort();
    }),
  });
  assert.equal(cancelled.run.status, "cancelled");
  assert.ok(cwd && !existsSync(cwd));
}

// --- Sin aislamiento del sistema: solo lectura ---------------------------------------------
{
  let request: AgentRequest | undefined;
  const marker = join(scratch, "ran-without-sandbox");
  const readOnly = await review({
    packageRoot, cwd: repo, store, model: "test/reviewer", log: () => {}, sandbox: { kind: "none", wrap: injected.wrap },
    runner: async (seenRequest) => {
      request = seenRequest;
      return { text: report([finding("Con sonda", [`text.ts@${short}:L2`], { command: `touch ${marker}; exit 1`, file: null })]), usage: { input: 0, output: 0, cacheRead: 0, usd: 0 }, error: null };
    },
  });
  assert.equal(request?.execute, false, "sin aislamiento el agente no recibe bash ni escritura");
  assert.match(request?.prompt ?? "", /read-only/);
  assert.equal(readOnly.findings[0]?.probe?.reproduced, false);
  assert.ok(!existsSync(marker), "el motor tampoco ejecuta la sonda");
  assert.ok(readOnly.run.gaps.some((gap) => gap.includes("solo de lectura")));
}

// --- Segunda revisión sobre un head nuevo -------------------------------------------------------
{
  store.rate(pass.id, "descartar", "pasa, no es un fallo");
  writeFileSync(join(repo, "text.ts"), "export function clip(text: string): string {\n  return text;\n}\n\n");
  git("commit", "-qam", "fix: stop clipping");
  const fixedSha = git("rev-parse", "HEAD");
  const fixedShort = fixedSha.slice(0, 10);
  let prompt = "";
  const second = await review({
    packageRoot, cwd: repo, store, model: "test/reviewer", log: () => {}, sandbox: injected, probeTimeoutMs: 1_000,
    runner: async (request) => {
      prompt = request.prompt;
      const probe = join(request.cwd, ".previewer-probes/clip.sh");
      assert.equal(readFileSync(probe, "utf8"), clip.probe?.source, "la sonda anterior vuelve a la copia");
      // Aunque el agente la estropee, el motor repite la original.
      writeFileSync(probe, "exit 1\n");
      const keys = new Map([...request.prompt.matchAll(/^(P\d+)\. (.+?)(?: \[|$)/gm)].map((match) => [match[2], match[1]]));
      return {
        text: `\`\`\`json\n${JSON.stringify({
          summary: "Ya no recorta.",
          findings: [{ ...finding("La línea vacía sigue", [`text.ts@${fixedShort}:L4`]), previous: keys.get("Línea vacía final") }, { ...finding("Repite clave", [`text.ts@${fixedShort}:L1`]), previous: keys.get("Línea vacía final") }],
          resolved: [{ previous: keys.get("Corta letras a la mitad"), note: "Devuelve el texto entero." }, { previous: keys.get("Sonda que deja un hijo"), note: "Creo que ya no pasa." }],
          gaps: [],
        })}\n\`\`\``,
        usage: { input: 0, output: 0, cacheRead: 0, usd: 0 }, error: null,
      };
    },
  });
  assert.equal(second.run.status, "done", second.run.error ?? "");
  assert.match(prompt, /^P\d+\. Corta letras a la mitad$/m, "el hallazgo abierto va en el prompt");
  assert.match(prompt, /restored at \.previewer-probes\/clip\.sh/);
  assert.match(prompt, /The user dismissed[\s\S]*Sonda que no falla \[user: descartar, pasa, no es un fallo\]/, "lo descartado se menciona para no repetirlo");
  assert.doesNotMatch(prompt, /^P\d+\. Sonda que no falla/m);
  const byTitle = new Map(second.findings.map((item) => [item.title, item]));
  const resolvedClip = byTitle.get("Corta letras a la mitad");
  assert.deepEqual([resolvedClip?.status, resolvedClip?.check?.probe?.exitCode, resolvedClip?.check?.note], ["resolved", 0, "La comprobación explícita de la sonda se ha superado."], "la sonda original ya no falla");
  const stillParent = byTitle.get("Sonda que deja un hijo");
  assert.deepEqual([stillParent?.status, stillParent?.current], ["unchecked", false], "un exit 1 sin comprobación explícita no fuerza que el fallo siga");
  assert.match(stillParent?.check?.note ?? "", /inconcluso/);
  const blankAgain = byTitle.get("La línea vacía sigue");
  assert.deepEqual([blankAgain?.status, blankAgain?.thread], ["persists", blank.thread]);
  assert.equal(byTitle.get("Repite clave")?.status, "new", "una clave usada dos veces no continúa dos hilos");
  assert.match(second.run.rejected.join("\n"), /Repite clave: referencia P\d+ desconocida o repetida/);
  assert.equal(byTitle.get("Sonda que no falla")?.status, "unchecked");
  assert.ok(second.run.gaps.some((gap) => gap.includes("«Sonda sin comando», de una revisión anterior, no se comprobó")));
  assert.ok(!existsSync(copiesRoot(repo)));
}

// --- Restaurar una sonda no sigue un enlace hacia fuera de la copia -----------------------------
{
  const quiet = (text: string) => async (): Promise<AgentResult> => ({ text, usage: { input: 0, output: 0, cacheRead: 0, usd: 0 }, error: null });
  const planted = join(repo, "planted-by-restore.sh");
  const head = git("rev-parse", "HEAD").slice(0, 10);
  const linked = await review({
    packageRoot, cwd: repo, store, model: "test/reviewer", log: () => {}, sandbox: injected, probeTimeoutMs: 1_000,
    runner: async (request) => {
      mkdirSync(join(request.cwd, ".previewer-probes"), { recursive: true });
      writeFileSync(join(request.cwd, ".previewer-probes/link.sh"), "exit 1\n");
      return quiet(report([finding("Con archivo de sonda", [`text.ts@${head}:L1`], { command: "bash .previewer-probes/link.sh", file: ".previewer-probes/link.sh" })]))();
    },
  });
  assert.equal(linked.findings.find((item) => item.title === "Con archivo de sonda")?.probe?.reproduced, false);
  const after = await review({
    packageRoot, cwd: repo, store, model: "test/reviewer", log: () => {}, sandbox: injected, probeTimeoutMs: 1_000,
    runner: async (request) => {
      const probe = join(request.cwd, ".previewer-probes/link.sh");
      assert.equal(readFileSync(probe, "utf8"), "exit 1\n");
      // El agente cambia la sonda por un enlace al repositorio de Samu antes de que el motor la repita.
      execFileSync("rm", [probe]);
      symlinkSync(planted, probe);
      return quiet(report([]))();
    },
  });
  assert.equal(after.run.status, "done", after.run.error ?? "");
  assert.ok(!existsSync(planted), "la restauración no escribe a través del enlace");
  assert.equal(after.findings.find((item) => item.title === "Con archivo de sonda")?.status, "unchecked");
}

// --- Leer una sonda no sigue un enlace hacia fuera de la copia ---------------------------------
{
  const secret = join(scratch, "private.txt");
  writeFileSync(secret, "clave privada\n");
  const head = git("rev-parse", "HEAD").slice(0, 10);
  const leaked = await review({
    packageRoot, cwd: repo, store, model: "test/reviewer", log: () => {}, sandbox: injected, probeTimeoutMs: 1_000,
    runner: async (request) => {
      mkdirSync(join(request.cwd, ".previewer-probes"), { recursive: true });
      symlinkSync(secret, join(request.cwd, ".previewer-probes/leak.sh"));
      // También a través de una carpeta enlazada.
      symlinkSync(scratch, join(request.cwd, ".previewer-probes/dir"));
      return { text: report([
        finding("Sonda enlazada", [`text.ts@${head}:L1`], { command: "exit 1", file: ".previewer-probes/leak.sh" }),
        finding("Carpeta enlazada", [`text.ts@${head}:L1`], { command: "exit 1", file: ".previewer-probes/dir/private.txt" }),
      ]), usage: { input: 0, output: 0, cacheRead: 0, usd: 0 }, error: null };
    },
  });
  for (const title of ["Sonda enlazada", "Carpeta enlazada"]) {
    const probe = leaked.findings.find((item) => item.title === title)?.probe;
    assert.equal(probe?.reproduced, false, title);
    assert.equal(probe?.source, null, `${title}: el contenido de fuera de la copia no se guarda`);
  }
}

// --- Un auxiliar perdido no es una reproducción del defecto ------------------------------------
{
  const head = git("rev-parse", "HEAD").slice(0, 10);
  const missingHelper = await review({
    packageRoot, cwd: repo, store, model: "test/reviewer", log: () => {}, sandbox: injected,
    runner: async (request) => {
      mkdirSync(join(request.cwd, ".previewer-probes"), { recursive: true });
      writeFileSync(join(request.cwd, ".previewer-probes/needs-helper.cjs"), "require('./missing-helper.cjs');\n");
      return { text: report([finding("Auxiliar ausente", [`text.ts@${head}:L1`], {
        command: "node .previewer-probes/needs-helper.cjs", file: ".previewer-probes/needs-helper.cjs",
      })]), usage: { input: 0, output: 0, cacheRead: 0, usd: 0 }, error: null };
    },
  });
  const probe = missingHelper.findings.find(item => item.title === "Auxiliar ausente")?.probe;
  assert.equal(probe?.exitCode, 1);
  assert.equal(probe?.reproduced, false, "un módulo ausente no demuestra el fallo del producto");
}

// --- Seguridad: la marca del revisor llega al hallazgo, y también «ya estaba antes de la rama» ---
{
  const marks = new ReviewStore(join(scratch, "marks.db"));
  const short = git("rev-parse", "HEAD").slice(0, 10);
  const marked = await review({
    packageRoot, cwd: repo, store: marks, model: "test/reviewer", log: () => {}, sandbox: injected,
    runner: async () => ({
      text: report([
        { ...finding("Inyección en la búsqueda", [`text.ts@${short}:L2`]), security: true },
        { ...finding("Lectura sin dueño", [`text.ts@${short}:L1`]), security: true, preexisting: true },
        { ...finding("Recorte normal", [`text.ts@${short}:L3`]), security: "yes", preexisting: 1 },
      ]),
      usage: { input: 0, output: 0, cacheRead: 0, usd: 0 }, error: null,
    }),
  });
  assert.deepEqual(marked.findings.map((item) => [item.title, item.security, item.preexisting]),
    [["Inyección en la búsqueda", true, false], ["Lectura sin dueño", true, true], ["Recorte normal", false, false]],
    "solo un true explícito marca; lo demás es un hallazgo corriente de la rama");
  // Una segunda revisión que lo vuelve a ver conserva el hilo aunque cambie la marca.
  const again = await review({
    packageRoot, cwd: repo, store: marks, model: "test/reviewer", log: () => {}, sandbox: injected,
    runner: async () => ({ text: report([{ ...finding("Inyección en la búsqueda", [`text.ts@${short}:L2`]), previous: "P1", security: true, preexisting: true }]), usage: { input: 0, output: 0, cacheRead: 0, usd: 0 }, error: null }),
  });
  const kept = again.findings.find((item) => item.current && item.title === "Inyección en la búsqueda");
  assert.deepEqual([kept?.thread, kept?.status, kept?.security, kept?.preexisting], [marked.findings[0]?.thread, "persists", true, true]);
  marks.close();
}

// --- Modelo del revisor: la familia que no escribió el código, con un respaldo que se declara
{
  const zero = { input: 0, output: 0, cacheRead: 0, usd: 0 };
  const models = new ReviewStore(join(scratch, "models.db"));
  const author = "openai-codex/gpt-6.2-sol", OPUS = "claude-bridge/claude-opus-5-6", ASTRA = "openai-codex/gpt-6.3-astra";
  const asked: string[] = [];
  const chosen = await review({
    packageRoot, cwd: repo, store: models, author, log: () => {}, sandbox: injected,
    runner: async (request) => { asked.push(`${request.model} ${request.thinking}`); return { text: report([]), usage: zero, error: null }; },
  });
  assert.deepEqual(asked, ["claude-bridge/claude-opus-5-6 high"]);
  assert.deepEqual([chosen.run.status, chosen.run.model, chosen.run.thinking, chosen.run.fallback], ["done", OPUS, "high", null]);

  // El modelo elegido no arranca: revisa el de respaldo y la revisión dice cuál y por qué.
  asked.length = 0;
  const logged: string[] = [];
  let runDir = "";
  const backed = await review({
    packageRoot, cwd: repo, store: models, author, log: (line) => logged.push(line), sandbox: injected,
    runner: async (request) => {
      asked.push(`${request.model} ${request.thinking}`);
      runDir = request.runDir;
      if (request.model.startsWith("claude-bridge/")) {
        writeFileSync(join(request.runDir, "events.jsonl"), "primer intento\n");
        return { text: "", usage: zero, error: "sin puente", unavailable: "el puente de Claude no está instalado" };
      }
      assert.ok(!existsSync(join(request.runDir, "events.jsonl")), "el segundo intento no hereda los registros del primero");
      return { text: report([]), usage: zero, error: null };
    },
  });
  assert.deepEqual(asked, ["claude-bridge/claude-opus-5-6 high", `${ASTRA} high`]);
  assert.deepEqual([backed.run.status, backed.run.model, backed.run.thinking], ["done", ASTRA, "high"]);
  assert.deepEqual(backed.run.fallback, { requested: OPUS, reason: "el puente de Claude no está instalado" });
  assert.equal(readFileSync(join(runDir, "events.primary.jsonl"), "utf8"), "primer intento\n", "lo que dejó el modelo elegido se conserva");
  assert.ok(logged.some((line) => /MODEL_FALLBACK .*claude-opus-5-6.*gpt-6\.3-astra/.test(line)), logged.join("\n"));

  // Tampoco arranca el respaldo: la revisión falla y nombra los dos motivos.
  const none = await review({
    packageRoot, cwd: repo, store: models, author, log: () => {}, sandbox: injected,
    runner: async (request) => ({ text: "", usage: zero, error: "nada", unavailable: `${request.model.split("/")[0]} sin sesión` }),
  });
  assert.equal(none.run.status, "failed");
  assert.match(none.run.error ?? "", /claude-bridge sin sesión.*openai-codex sin sesión/);

  // Un modelo pedido a mano (el banco) no se sustituye: compararlos sería medir otra cosa.
  asked.length = 0;
  const manual = await review({
    packageRoot, cwd: repo, store: models, model: "test/reviewer", log: () => {}, sandbox: injected,
    runner: async (request) => { asked.push(request.model); return { text: "", usage: zero, error: "nada", unavailable: "no existe" }; },
  });
  assert.deepEqual([asked, manual.run.status, manual.run.model, manual.run.fallback], [["test/reviewer"], "failed", "test/reviewer", null]);
  assert.match(manual.run.error ?? "", /no existe/);

  // Sin saber quién escribió, vale lo que supo la revisión anterior de la rama; y lo escrito por Claude lo revisa ChatGPT.
  const before = { author: process.env.N_EIN_AUTHOR_MODEL, claude: process.env.CLAUDECODE };
  delete process.env.N_EIN_AUTHOR_MODEL;
  delete process.env.CLAUDECODE;
  const quiet = { packageRoot, cwd: repo, store: models, log: () => {}, sandbox: injected, runner: async () => ({ text: report([]), usage: zero, error: null }) };
  const remembered = await review(quiet);
  assert.deepEqual([remembered.run.author, remembered.run.model], [author, OPUS]);
  process.env.N_EIN_AUTHOR_MODEL = OPUS;
  const crossed = await review(quiet);
  assert.deepEqual([crossed.run.author, crossed.run.model, crossed.run.thinking], [OPUS, ASTRA, "high"]);
  for (const [name, value] of [["N_EIN_AUTHOR_MODEL", before.author], ["CLAUDECODE", before.claude]] as const) if (value === undefined) delete process.env[name]; else process.env[name] = value;
  models.close();
}

// --- El puente de Claude: se carga entero o la revisión dice qué falta --------------------------
{
  const home = process.env.N_EIN_HOME!;
  const { claudeBridge: bridgeVersion, claude: claudeVersion } = JSON.parse(readFileSync(join(packageRoot, "runtime.json"), "utf8"));
  const bridgeDir = join(home, "runtimes/claude-bridge", bridgeVersion.version, "global/node_modules/pi-claude-bridge");
  const claudeBin = join(home, "runtimes/claude", claudeVersion.version, "bin/claude");
  const config = join(home, "dev/pi-agent/claude-bridge.json");
  const missing = (): string => {
    const bridge = claudeBridge(packageRoot);
    return "missing" in bridge ? bridge.missing : "";
  };
  assert.match(missing(), /puente de Claude no está instalado/);
  mkdirSync(bridgeDir, { recursive: true });
  writeFileSync(join(bridgeDir, "package.json"), "{}");
  assert.match(missing(), /Claude Code gestionado/);
  mkdirSync(join(claudeBin, ".."), { recursive: true });
  writeFileSync(claudeBin, "#!/bin/sh\n", { mode: 0o755 });
  // FAIL CLOSED -> Sin el envoltorio de n_ein el puente usaría su propio Claude, con las claves de pago del entorno.
  assert.match(missing(), /abre Pi con nein/);
  mkdirSync(join(config, ".."), { recursive: true });
  writeFileSync(config, JSON.stringify({ provider: { pathToClaudeCodeExecutable: claudeBin } }));
  assert.match(missing(), /abre Pi con nein/, "un ejecutable existente fuera del envoltorio no vale");
  writeFileSync(config, JSON.stringify({ provider: { pathToClaudeCodeExecutable: join(packageRoot, "bin/n-ein-claude-bridge") } }));
  assert.deepEqual(claudeBridge(packageRoot), {
    extension: bridgeDir,
    env: { CLAUDE_CONFIG_DIR: join(home, "dev/claude"), N_EIN_BRIDGE_CLAUDE_BIN: claudeBin },
  });
  // El runner no llega a preparar nada cuando falta el puente: lo dice sin gastar tiempo ni modelo.
  rmSync(config);
  const blocked = await piRunner(packageRoot)({
    cwd: repo, origin: repo, prompt: "x", runDir: join(scratch, "blocked-run"), model: "claude-bridge/claude-fable-5-2", thinking: "high",
    signal: new AbortController().signal, timeoutMs: 1_000, execute: false,
  });
  assert.match(blocked.unavailable ?? "", /abre Pi con nein/);
  assert.ok(!existsSync(join(scratch, "blocked-run")), "sin modelo no se crea ni la carpeta de la ejecución");
  // Un error en el primer mensaje es «no disponible»; tras un mensaje completo, un fallo a mitad.
  // El puente escribe el error también como texto del mensaje: eso no cuenta como respuesta del modelo.
  const silent = JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "401 sin sesión" }], stopReason: "error", errorMessage: "401 sin sesión", usage: { input: 0, output: 0, cacheRead: 0 } } });
  assert.equal(summarizeEvents([silent]).unavailable, "401 sin sesión");
  const spoke = JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "miro" }], usage: { input: 9, output: 4, cacheRead: 0 } } });
  assert.equal(summarizeEvents([spoke, silent]).unavailable, undefined, "a mitad de revisión es un fallo, no un cambio de modelo");
  assert.equal(summarizeEvents([spoke, silent]).error, "401 sin sesión");
}

// --- Una letra partida entre dos trozos de salida llega entera ----------------------------------
{
  const message = JSON.stringify({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "revisión añadida" }], stopReason: "stop", usage: { input: 1, output: 1, cacheRead: 0 } } });
  const at = Buffer.byteLength(message.slice(0, message.indexOf("ñ"))) + 1;
  const whole = Buffer.from(message), octal = (part: Buffer): string => [...part].map((byte) => `\\${byte.toString(8).padStart(3, "0")}`).join("");
  const pi = join(scratch, "pi-partido"), saved = { pi: process.env.N_EIN_PI_BIN, codegraph: process.env.N_EIN_CODEGRAPH_BIN };
  writeFileSync(pi, `#!/bin/sh\nprintf '${octal(whole.subarray(0, at))}'\nsleep 0.3\nprintf '${octal(whole.subarray(at))}\\n'\n`, { mode: 0o755 });
  process.env.N_EIN_PI_BIN = pi;
  process.env.N_EIN_CODEGRAPH_BIN = join(scratch, "sin-codegraph");
  const runDir = join(scratch, "split-run");
  const split = await piRunner(packageRoot)({
    cwd: repo, origin: repo, prompt: "x", runDir, model: "test/reviewer", thinking: "low",
    signal: new AbortController().signal, timeoutMs: 20_000, execute: false,
  });
  assert.equal(split.error, null);
  assert.equal(split.text, "revisión añadida");
  assert.equal(readFileSync(join(runDir, "events.jsonl"), "utf8"), `${message}\n`);
  for (const [name, value] of [["N_EIN_PI_BIN", saved.pi], ["N_EIN_CODEGRAPH_BIN", saved.codegraph]] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

// --- Nada que revisar --------------------------------------------------------------------------
{
  const controller = new AbortController();
  const lateProbe = join(scratch, "after-probe-abort");
  const head = git("rev-parse", "HEAD").slice(0, 10);
  const stopped = await review({
    packageRoot, cwd: repo, store, model: "test/reviewer", signal: controller.signal, sandbox: injected, log: () => {},
    runner: async () => {
      setTimeout(() => controller.abort(), 100);
      return { text: report([finding("Cancelar sonda", [`text.ts@${head}:L1`], {
        command: `(sleep 1; touch ${lateProbe}) & sleep 10`, file: null,
      })]), usage: { input: 0, output: 0, cacheRead: 0, usd: 0 }, error: null };
    },
  });
  assert.equal(stopped.run.status, "cancelled");
  await Bun.sleep(1_200);
  assert.ok(!existsSync(lateProbe), "cancelar durante las sondas mata también sus hijos");
}

await assert.rejects(review({ packageRoot, cwd: repo, head: "main", store, model: "test/reviewer", log: () => {} }), /nada que revisar/);

store.close();
console.log("previewer engine: OK");
