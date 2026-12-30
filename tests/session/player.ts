// [CHECK] Ejecuta un guion sobre la sesión en TypeScript con un motor de mentira y recoge cada pantalla.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parsePatch } from "../../session/src/difftext.ts";
import type { Answer, Disposition, Engine, EngineEvent, ModelInfo } from "../../session/src/engine.ts";
import { painter } from "../../session/src/paint.ts";
import { screen } from "../../session/src/screen.ts";
import { Session, type Options } from "../../session/src/session.ts";
import type { Frame } from "../screens.ts";
import type { Script, Step, SurveyData } from "./scripts.ts";

const ALL = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
const CATALOG: ModelInfo[] = [
  { provider: "nein", id: "auto", name: "n_ein · un modelo por encargo", context: 272_000, levels: ["medium"] },
  { provider: "openai-codex", id: "gpt-6-luna", name: "GPT-6 Luna", context: 272_000, levels: ALL },
  { provider: "openai-codex", id: "gpt-6.2-sol", name: "GPT-6.2 Sol", context: 500_000, levels: ALL.slice(1) },
  { provider: "claude-bridge", id: "claude-opus-5-5", name: "Claude Opus 5.5 1M", context: 1_000_000, levels: ALL.slice(2) },
  { provider: "local", id: "eco", name: "Eco", context: 32_000, levels: ["off"] },
];
const RUNTIME = { schema: 1, pi: { version: "1.7.0", model: "nein/auto", thinking: "medium" }, routing: {
  mecanico: { model: "openai-codex/gpt-6-luna", thinking: "high" }, ordinario: { model: "openai-codex/gpt-6.2-sol", thinking: "medium" },
  riesgo: { model: "openai-codex/gpt-6.2-sol", thinking: "high" }, abierto: { model: "openai-codex/gpt-6.2-sol", thinking: "high" } } };

export class FakeEngine implements Engine {
  log: string[] = [];
  queue: string[] = [];
  model: { model: string; thinking: string } | undefined;
  rejected = "";
  keep = false;
  /** Lo que contesta Pi cuando no acepta algo. */
  accept(): void { if (this.rejected) throw new Error(this.rejected); }
  tell: (event: EngineEvent) => void = () => {};
  constructor(private readonly script: Script, private readonly data: () => SurveyData) {}
  listen(listener: (event: EngineEvent) => void): void { this.tell = listener; }
  async prompt(text: string, steer = false): Promise<Disposition> { this.log.push(`${steer ? "cola" : "encargo"} ${text}`); this.accept(); return steer ? "queued" : "started"; }
  async unqueue(): Promise<string[]> { return this.queue.splice(0); }
  async abort(): Promise<void> {}
  answer(question: string, answer: Answer): void {
    this.log.push(`responde ${question} ${!answer ? "nada" : "value" in answer ? answer.value : answer.confirmed ? "sí" : "no"}`);
  }
  async commands() { return this.script.commands; }
  async newSession(): Promise<boolean> { return !this.keep; }
  async switchSession(): Promise<boolean> { this.accept(); return !this.keep; }
  async compact(): Promise<void> {}
  async stats() { return { ...this.data().stats, ...(this.script.models ? this.model : {}) }; }
  async history() { return this.script.history; }
  async models() { return this.script.models ? CATALOG : []; }
  async setModel(provider: string, id: string): Promise<void> { this.model = { thinking: "medium", ...this.model, model: `${provider}/${id}` }; this.accept(); }
  async setThinking(level: string): Promise<void> { this.model = { model: "nein/auto", ...this.model, thinking: level }; }
  async close(): Promise<void> {}
}

export async function play(script: Script): Promise<Frame[]> {
  let data = script.survey, now = Date.UTC(2026, 11, 11, 9), quit = false;
  let packageRoot = "", settings = "";
  if (script.models) {
    packageRoot = mkdtempSync(join(tmpdir(), "nein-session-models-"));
    writeFileSync(join(packageRoot, "runtime.json"), JSON.stringify(RUNTIME));
    settings = join(packageRoot, "canal/models.json");
    process.env.N_EIN_MODELS_FILE = settings;
    if (script.settings) { mkdirSync(dirname(settings)); writeFileSync(settings, script.settings); }
  }
  const engine = new FakeEngine(script, () => data);
  const options: Options = {
    project: "/home/samu/proyecto", packageRoot, channel: "preview", lang: script.lang, motion: script.motion, hideThinking: false, resumed: script.resumed,
    mouse: true, notifications: true, copyTo: "", now: () => now,
    survey: async () => ({ path: "", closed: false, commits: [], merged: "", ...data, root: "", worktree: "", tasks: data.tasks.map((task, index) => ({ ...task, index: index + 1, line: index, done: task.state === "done" })) }),
    diff: async () => parsePatch(script.patch), files: async () => script.files,
    sessions: async () => script.sessions.map((saved) => ({ ...saved, when: new Date(saved.when) })),
    remember() {}, saveHideThinking() {}, saveMotion() {}, copy: (text) => { engine.log.push(`copia ${text}`); }, notify: (text) => { engine.log.push(`avisa ${text}`); },
    edit: async () => {}, leave: () => { quit = true; }, ...(script.reopen ? { reopen: async () => { engine.accept(); return engine; } } : {}),
  };
  const session = new Session(engine, options, painter(script.color));
  session.start();
  await session.idle();
  const frames: Frame[] = [];
  for (const step of script.steps) {
    if (quit) break;
    await apply(step);
    await session.idle();
    const shown = screen(session);
    const log = engine.log.splice(0);
    frames.push({ screen: shown.lines.join("\n"), title: session.title, cursor: shown.cursor ? [shown.cursor.column, shown.cursor.row] : null, log, quit });
  }
  if (settings) try { frames.at(-1)?.log.push(`ajustes ${readFileSync(settings, "utf8")}`); } catch { /* sin ajustes guardados */ }
  return frames;

  async function apply(step: Step): Promise<void> {
    if ("resize" in step) session.resize(...step.resize);
    else if ("key" in step) session.key({ name: step.key, text: [...step.key].length === 1 ? step.key : "" });
    else if ("text" in step) for (const char of step.text) { session.key({ name: char === " " ? "space" : char, text: char }); await session.idle(); }
    else if ("paste" in step) session.paste(step.paste);
    else if ("wait" in step) { now += step.wait; session.tick(); }
    else if ("event" in step) engine.tell(step.event);
    else if ("survey" in step) { data = step.survey; session.measure(); }
    else if ("mouse" in step) session.mouse(step.mouse, ...step.at);
    else if ("wheel" in step) session.wheel(step.at[0], step.wheel);
    else if ("focus" in step) session.focused(step.focus);
    else if ("reject" in step) engine.rejected = step.reject;
    else if ("keep" in step) engine.keep = step.keep;
    else if ("stored" in step) { mkdirSync(dirname(settings), { recursive: true }); writeFileSync(settings, step.stored); }
    else engine.queue = step.queue;
  }
}
