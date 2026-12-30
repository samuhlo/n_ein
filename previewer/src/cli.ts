// =============================================================================
// [FLOW] ENTRADA DEL REVISOR
// uso: n-ein-previewer review [--base REF] [--head REF] [--pr URL] [--risk TEXTO] [--full] [--background | --no-open] [--json]
//      n-ein-previewer open [--once] | handoff [--json] | status | stop | check
// El usuario entra por `nein previewer` o el Panel; el agente, por bin/n-ein-previewer.
// `status` y `check` son para el Panel y `doctor`: leen, no revisan ni crean nada.
// `open` enseña la TUI (src/tui); el resto escribe una vez y termina.
// =============================================================================

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { announce, launch, reviewInTurn, type Detached } from "./background.ts";
import { review } from "./engine.ts";
import { probeLabel } from "./probe-result.ts";
import { selfReviewed } from "./reviewer.ts";
import { headline } from "./suite.ts";
import { current as currentOf, branchTip, resolveRange } from "./git.ts";
import { handoffBrief } from "./handoff.ts";
import { confirmed } from "./process.ts";
import { sandboxFor } from "./sandbox.ts";
import { ReviewStore, riskLine, runDirOf, storePath } from "./store.ts";
import { ChainStore, planChain, reviewChain } from "./chains.ts";
import { ReviewData } from "./data.ts";
import { openReviewer, printOnce, type Opened } from "./tui/open.ts";
import { wordsFor } from "./tui/words.ts";
import { clean, cleanValue } from "../../session/src/text.ts";

const packageRoot = resolve(import.meta.dir, "../..");
const USAGE = "uso: n-ein-previewer review [--base REF] [--head REF] [--pr URL] [--risk TEXTO] [--full] [--background | --no-open] [--json]\n       n-ein-previewer chain --file MANIFIESTO [--plan] [--again] [--no-open] [--json]\n       n-ein-previewer chains\n       n-ein-previewer open [--chain NOMBRE] [--once]\n       n-ein-previewer handoff [--chain NOMBRE] [--json]\n       n-ein-previewer status [--chain NOMBRE | --branch RAMA]\n       n-ein-previewer stop [--chain NOMBRE]\n       n-ein-previewer check\n";
/** Lo que se espera a que la revisión parada borre su copia. */
const STOP_MS = 60_000;
const refuse = (reason = ""): never => {
  process.stderr.write(`${reason && `[ERR] :: ARGS_BAD :: reason: ${reason}\n`}${USAGE}`);
  process.exit(64);
};
const options = () => parseArgs({
  allowPositionals: true,
  options: {
    base: { type: "string" },
    head: { type: "string" },
    pr: { type: "string" },
    project: { type: "string" },
    file: { type: "string" },
    chain: { type: "string" },
    // La rama por la que se pregunta, aunque la carpeta tenga otra.
    branch: { type: "string" },
    plan: { type: "boolean", default: false },
    again: { type: "boolean", default: false },
    json: { type: "boolean", default: false },
    "no-open": { type: "boolean", default: false },
    risk: { type: "string" },
    // La rama entera, aunque ya se haya revisado.
    full: { type: "boolean", default: false },
    background: { type: "boolean", default: false },
    // La pone `--background` en el proceso que sigue solo, con los commits que fijó: al acabar, avisa.
    detached: { type: "string" },
    once: { type: "boolean", default: false },
  },
});
type Given = ReturnType<typeof options>;
function given(): Given {
  try { return options(); } catch (error) { return refuse(error instanceof Error ? error.message : String(error)); }
}
const { values, positionals } = given();
const VERBS = ["review", "chain", "chains", "open", "handoff", "status", "stop", "check"];
if (!VERBS.includes(positionals[0] ?? "")) refuse();
if ((values.chain && !["open", "handoff", "status", "stop"].includes(positionals[0]!))
  || ((values.file || values.plan || values.again) && positionals[0] !== "chain")
  || (positionals[0] === "chain" && (values.base || values.head || values.pr))
  || ((values.risk !== undefined || values.full || values.background || values.detached !== undefined) && positionals[0] !== "review")
  || (values.background && (values.json || values["no-open"]))
  || (values.branch && (positionals[0] !== "status" || values.chain))
  || (values.once && positionals[0] !== "open")) refuse();

const current = (): ReturnType<typeof currentOf> => currentOf(values.project ?? process.cwd());

// Con terminal y sin --json, la TUI se abre aquí al acabar; si no, vuelve la línea que dice dónde quedó.
const here = !!process.stdin.isTTY && !!process.stdout.isTTY && process.env.TERM !== "dumb" && !values.json;
const show = (chain?: string): Promise<Opened> => openReviewer({ packageRoot, project: values.project ?? process.cwd(), chain, here });

if (positionals[0] === "chains") {
  try {
    const path = storePath(packageRoot);
    const store = existsSync(path) ? new ReviewStore(path) : null;
    const rows = store ? new ChainStore(store).list(current().repo) : [];
    console.log(JSON.stringify(rows, null, 2)); store?.close(); process.exit(0);
  } catch (error) { console.error(String(error)); process.exit(1); }
}

if (positionals[0] === "chain") {
  const controller = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => controller.abort());
  try {
    if (!values.file) throw new Error("indica el manifiesto con --file");
    const definition: unknown = JSON.parse(readFileSync(values.file, "utf8"));
    const cwd = values.project ?? process.cwd();
    if (values.plan) { console.log(JSON.stringify(planChain(cwd, definition), null, 2)); process.exit(0); }
    const result = await reviewChain({ packageRoot, cwd, definition, again: values.again, signal: controller.signal });
    const open = async (): Promise<string | null> => values["no-open"] ? null : (await show(result.chain.name)).message;
    if (values.json) console.log(JSON.stringify({ ...result, opened: await open() }, null, 2));
    else {
      const { chain, findings } = cleanValue(result) as typeof result;
      console.log(`// 000 CADENA · ${chain.name} · ${chain.complete ? "integración revisada" : "parcial: integración pendiente"}`);
      chain.stages.forEach((stage, i) => console.log(`▏ ${i + 1}. ${stage.name} · ${stage.status} · ${stage.baseSha.slice(0, 12)} → ${stage.headSha.slice(0, 12)}${stage.error ? ` · ${stage.error}` : ""}`));
      if (chain.drift.length) console.log(`▏ referencias cambiadas desde el snapshot: ${chain.drift.join(", ")}`);
      findings.forEach(f => {
        const history = chain.history[f.thread] ?? [];
        console.log(`\n${f.status} · ${f.title}\n▏ ${f.plain}\n▏ ${history.map(e => `${e.stage}: ${e.outcome}`).join(" → ")}`);
      });
      const opened = await open();
      if (opened) console.log(`\n${opened}`);
    }
    process.exit(result.chain.complete && !controller.signal.aborted ? 0 : 1);
  } catch (error) { console.error(`[ERR] :: CHAIN_FAIL :: ${String(error)}`); process.exit(1); }
}

if (positionals[0] === "open") {
  try {
    const { ok, message } = values.once ? await printOnce({ packageRoot, project: values.project ?? process.cwd(), chain: values.chain }) : await show(values.chain);
    if (message) process.stdout.write(message.endsWith("\n") ? message : `${message}\n`);
    process.exit(ok ? 0 : 1);
  } catch (error) {
    process.stderr.write(`[ERR] :: OPEN_FAIL :: reason: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}

// El Panel lo lee en cada apertura: sin almacén no lo crea, y una rama sin cambios propios no se ofrece.
if (positionals[0] === "status") {
  try {
    const here = current(), { repo } = here, branch = values.branch ?? here.branch;
    const head = branch === here.branch ? here.head : branchTip(repo, branch) ?? "";
    let reason = "";
    try {
      if (!values.chain) resolveRange(repo, values.branch ? { head: values.branch } : {});
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
    const path = storePath(packageRoot);
    const store = existsSync(path) ? new ReviewStore(path) : null;
    const session = store ? values.chain ? new ChainStore(store).find(repo, values.chain) : store.findSession(repo, branch) : null;
    const chain = session && store && values.chain ? new ChainStore(store).view(session.id) : null;
    if (values.chain && !chain) reason = "cadena no registrada";
    const findings = session && store ? store.findings(session.id) : [];
    const running = session && store ? store.running(session.id) : null;
    const queued = session && store ? store.queued(session.id) : null;
    const last = session && store ? store.runs(session.id).findLast((run) => run.status !== "running") : null;
    const reviewed = values.chain && !chain?.complete ? null : session && store ? (store.runs(session.id).filter((run) => run.status === "done").at(-1)?.headSha ?? null) : null;
    store?.close();
    const open = findings.filter((item) => item.rating?.verdict !== "descartar");
    process.stdout.write(`${JSON.stringify({
      branch, head, reviewable: reason === "", reason, session: session?.id ?? null, reviewed,
      running: running && { started: running.started, head: running.headSha },
      queued: queued && { head: queued.headSha },
      last: last ? { status: last.status, head: last.headSha } : null,
      current: open.filter((item) => item.current).length,
      unchecked: open.filter((item) => item.status === "unchecked").length,
      unrated: open.filter((item) => item.current && !item.rating).length,
      selected: findings.filter((item) => item.selected && item.status !== "resolved").length,
      ...(values.chain ? { chain } : {}),
    })}\n`);
    process.exit(0);
  } catch (error) {
    process.stderr.write(`[ERR] :: STATUS_FAIL :: reason: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}

// Parar es pedírselo a quien la lleva, como ctrl+c: cierra la revisión como cancelada y borra su copia.
if (positionals[0] === "stop") {
  try {
    const { repo, branch } = current();
    const store = ReviewStore.forPackage(packageRoot), name = values.chain ? `cadena ${values.chain}` : branch;
    const session = values.chain ? new ChainStore(store).find(repo, values.chain) : store.findSession(repo, branch);
    const run = session && store.running(session.id);
    // FAIL CLOSED -> Sin confirmar la identidad, el pid podría ser ya de otro. Que no conste muerto no basta.
    if (run && (!run.owner || !confirmed(run.owner))) throw new Error("no se puede confirmar qué proceso la lleva; no se para nada");
    // Parar es no revisar: lo que esperaba turno también se va, y antes, para que no empiece al quedar libre la rama.
    const dropped = !!session && store.queued(session.id) !== null && store.dequeue(session.id);
    if (!run?.owner) { console.log(dropped ? `// 003 REVISOR · ya no espera ninguna revisión · ${name}` : `// 003 REVISOR · no hay ninguna revisión en marcha · ${name}`); process.exit(0); }
    process.kill(run.owner.pid, "SIGTERM");
    const limit = Date.now() + STOP_MS;
    while (store.run(run.id)?.status === "running" && Date.now() < limit) await Bun.sleep(100);
    if (store.run(run.id)?.status === "running") throw new Error(`sigue cerrando tras ${STOP_MS / 1000} s`);
    console.log(`// 003 REVISOR · revisión parada${dropped ? ", y la que esperaba" : ""} · ${name}`);
    process.exit(0);
  } catch (error) {
    process.stderr.write(`[ERR] :: STOP_FAIL :: reason: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}

// Para `doctor`: el aislamiento que tendrían las sondas aquí y que la TUI puede abrirse.
if (positionals[0] === "check") {
  const area = mkdtempSync(join(tmpdir(), "nein-previewer-check-"));
  let line = "";
  try {
    for (const name of ["copy", "origin"]) mkdirSync(join(area, name));
    const { kind } = sandboxFor(join(area, "copy"), join(area, "origin"));
    // Una petición sobre un almacén vacío prueba la vista, y cargar la TUI, que están las piezas de Pi que usa.
    const store = new ReviewStore(":memory:");
    try {
      let answer = "";
      try { new ReviewData(store, packageRoot, "es").view("doctor"); } catch (error) { answer = error instanceof Error ? error.message : String(error); }
      if (answer !== "sesión desconocida") throw new Error(`la vista del revisor no responde: ${answer}`);
    } finally {
      store.close();
    }
    await import("./tui/app.ts");
    const isolation = kind === "none"
      ? `sin aislamiento: las revisiones no ejecutan tests ni sondas${process.platform === "linux" ? "; instala bubblewrap" : ""}`
      : `aislamiento ${kind}`;
    line = `// 003 REVISOR · ${isolation} · TUI lista\n`;
  } catch (error) {
    process.stderr.write(`[ERR] :: CHECK_FAIL :: reason: ${error instanceof Error ? error.message : String(error)}\n`);
  }
  // process.exit no pasa por un finally: el temporal se borra antes de salir.
  rmSync(area, { recursive: true, force: true });
  process.stdout.write(line);
  process.exit(line ? 0 : 1);
}

if (positionals[0] === "handoff") {
  try {
    const { repo, head, branch } = current();
    const store = ReviewStore.forPackage(packageRoot);
    const session = values.chain ? new ChainStore(store).find(repo, values.chain) : store.findSession(repo, branch);
    if (!session) {
      process.stdout.write(`No p_reviewer session exists for ${values.chain ? `chain:${values.chain}` : branch}. Nothing to apply: offer to open the reviewer first.\n`);
      process.exit(0);
    }
    const selection = store.selection(session.id);
    const chain = values.chain ? new ChainStore(store).view(session.id) : null;
    if (values.json) process.stdout.write(`${JSON.stringify({ session, selection, ...(chain ? { chain } : {}) }, null, 2)}\n`);
    else process.stdout.write(handoffBrief(session, selection, head, chain));
    store.close();
    process.exit(0);
  } catch (error) {
    process.stderr.write(`[ERR] :: HANDOFF_FAIL :: reason: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}

const risk = riskLine(values.risk ?? "");
if (values.background) {
  try {
    console.log(await launch({ packageRoot, project: values.project ?? process.cwd(), base: values.base, head: values.head, pr: values.pr, risk, full: values.full }));
    process.exit(0);
  } catch (error) {
    process.stderr.write(`[ERR] :: LAUNCH_FAIL :: reason: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}

const controller = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => controller.abort());

try {
  const asked = { packageRoot, cwd: values.project ?? process.cwd(), prUrl: values.pr, risk, full: values.full, signal: controller.signal };
  const outcome = values.detached === undefined ? await review({ ...asked, base: values.base, head: values.head })
    : await reviewInTurn({ ...asked, ...(JSON.parse(values.detached) as Detached) });
  // Otra más nueva de la misma rama la sustituyó en la cola, y lleva dentro lo que esta iba a revisar.
  if (!outcome) process.exit(0);
  if (values.detached) await announce(outcome);
  // La revisión ya está guardada: si la TUI no se abre, la línea dice cómo abrirla.
  const open = async (): Promise<string | null> => outcome.run.status === "done" && !values["no-open"] ? (await show()).message : null;
  if (values.json) process.stdout.write(`${JSON.stringify({ ...outcome, opened: await open() }, null, 2)}\n`);
  else {
    // La rama escribe parte de esto (el comando de la suite, su salida, los hallazgos que la citan): sin controles de terminal.
    const { run, findings } = cleanValue(outcome) as typeof outcome;
    console.log(`// 000  REVISIÓN ${run.status.toUpperCase()}`);
    if (run.error) console.log(`▏ ${run.error}`);
    console.log(`▏ modelo: ${run.model} · ${run.thinking}`);
    console.log(`▏ ${run.since ? `mira lo nuevo desde ${run.since.slice(0, 12)}, ya revisado; con --full, la rama entera` : "mira la rama entera"}`);
    if (run.author) console.log(`▏ escrito con: ${run.author}`);
    if (run.fallback) console.log(`▏ ${wordsFor("es").modelFallback(run.model, run.fallback.requested, run.fallback.reason, selfReviewed(run.author, run.model))}`);
    if (run.spec) console.log(run.spec.source === "none" ? `▏ sin especificación: ${run.spec.note}`
      : `▏ especificación: ${run.spec.path} ${run.spec.source === "head" ? "del head" : `del árbol de trabajo, fuera de git · modificado ${run.spec.modified}`}`);
    if (run.risk) console.log(`▏ riesgo declarado: ${run.risk}`);
    if (run.suite) {
      const { outcome, command, reason, head } = run.suite;
      console.log(`▏ ${[wordsFor("es").suite[outcome], command, headline(reason)].filter(Boolean).join(" · ")}`);
      if (outcome === "regressed" || outcome === "failed") console.log((head?.output ?? "").split("\n").slice(-12).map((line) => `▏    ${line}`).join("\n"));
    }
    if (run.summary) console.log(`\n${run.summary}`);
    if (run.tour.length) console.log("\n// 001  RECORRIDO");
    run.tour.forEach((step, index) => {
      if (step.earlier && !run.tour[index - 1]?.earlier) console.log(`\n${wordsFor("es").earlier((run.since ?? "").slice(0, 12))}`);
      console.log(`\n${index + 1}. ${step.title}`);
      console.log(`▏ ${step.plain}${step.why ? ` ${step.why}` : ""}`);
      console.log(`▏ ${step.files.join(" · ")}`);
    });
    if (findings.length) console.log("\n// 002  HALLAZGOS");
    const label = { new: "nuevo", persists: "sigue", resolved: "resuelto", unchecked: "sin comprobar" } as const;
    findings.forEach((item, index) => {
      const probe = item.check?.probe ?? item.probe;
      const shown = probe ? ` · ${probeLabel(probe)}` : "";
      const marks = `${item.security ? " · seguridad" : ""}${item.preexisting ? " · ya estaba antes de la rama" : ""}`;
      console.log(`\n${String(index + 1).padStart(2, "0")} ${label[item.status]} · ${item.severity} · ${item.kind}${marks} · ${item.title}${shown}`);
      console.log(`▏ ${item.plain}`);
      if (probe?.reason) console.log(`▏ ${probe.reason}`);
      if (probe?.baseline) console.log(`▏ base ${probe.baseline.sha.slice(0, 12)}: ${probeLabel({ ...probe, ...probe.baseline })} · ${probe.baseline.reason}`);
      if (item.check) console.log(`▏ ${item.check.note}`);
      if (item.status !== "resolved") for (const citation of item.citations) console.log(`▏ ${citation.ref}`);
    });
    for (const gap of run.gaps) console.log(`\n· pendiente: ${gap}`);
    for (const item of run.skipped) console.log(`\n· omitido por la suite (esperado): ${item}`);
    for (const shot of run.screenshots) console.log(`\n· captura: ${shot.caption} · ${join(runDirOf(packageRoot, run.id), "screenshots", shot.name)}`);
    if (run.rejected.length) console.log(`\n· apartados: ${run.rejected.length} (sin citas válidas o mal formados)`);
    const opened = await open();
    if (opened) console.log(`\n${opened}`);
  }
  process.exit(outcome.run.status === "done" ? 0 : 1);
} catch (error) {
  process.stderr.write(`[ERR] :: REVIEW_FAIL :: reason: ${clean(error instanceof Error ? error.message : String(error))}\n`);
  process.exit(1);
}
