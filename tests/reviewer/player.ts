// [CHECK] Ejecuta un guion sobre el revisor con un almacén y un Herdr de mentira y recoge cada pantalla.
import { painter } from "../../session/src/paint.ts";
import { Refusal } from "../../previewer/src/tui/apply.ts";
import { Review, type World } from "../../previewer/src/tui/review.ts";
import { screen } from "../../previewer/src/tui/screen.ts";
import type { FindingView, ViewModel } from "../../previewer/src/view-model.ts";
import type { Frame } from "../screens.ts";
import type { Script, Step } from "./scripts.ts";

export async function play(script: Script): Promise<Frame[]> {
  let view = structuredClone(script.view), now = Date.UTC(2026, 11, 11, 9), quit = false, fail = script.fail, review = "";
  let apply: { target?: string; code?: string; detail?: string } = { target: "claude · w1:p1" };
  let found: { session: string | null; name: string } = { session: "s1", name: "feat/clip" };
  const log: string[] = [];
  const sound = (): void => { if (fail) throw new Error(fail); };
  const change = (id: string, edit: (f: FindingView) => void): ViewModel => {
    sound();
    const f = view.findings.find((one) => one.id === id)!;
    edit(f);
    f.canPick = f.status !== "resolved" && f.rating?.verdict !== "descartar";
    if (!f.canPick) f.selected = false;
    view = { ...view, picked: view.findings.filter((one) => one.selected).length, version: `${view.version}+` };
    return structuredClone(view);
  };
  const reach = (): void => { if (apply.code) throw new Refusal(apply.code, apply.detail ?? ""); };
  const world: World = {
    lang: script.view.lang, session: "s1", now: () => now,
    view: async (run) => { log.push(`vista ${run}`); sound(); return structuredClone(run ? script.runs[run]! : view); },
    version: async () => { sound(); return view.version; },
    progress: async () => ({ status: "running", started: "2026-12-11T08:56:48Z", activity: script.activity }),
    rate: async (id, verdict, reason) => { log.push(`valora ${id} ${verdict} «${reason}»`); return change(id, (f) => { f.rating = { verdict, reason: reason || null }; }); },
    select: async (id, selected) => { log.push(`marca ${id} ${selected}`); return change(id, (f) => { f.selected = selected; }); },
    find: async () => { sound(); return { ...found, repo: "/usr" }; },
    review: async () => { log.push("revisa"); return review; },
    copy: (text) => { log.push(`copia ${text}`); },
    edit: async (path, line) => { log.push(`edita ${path}:${line}`); },
    leave: () => { quit = true; },
    ...(script.herdr ? {
      notify: async (title: string, body: string) => { log.push(`avisa ${title} · ${body}`); },
      apply: { check: async () => { reach(); return apply.target!; }, send: async (phrase: string) => { reach(); log.push(`entrega ${phrase}`); return "claude"; } },
    } : {}),
  };
  const m = new Review(world, painter(script.color));
  m.open();
  await m.idle();
  const frames: Frame[] = [];
  for (const step of script.steps) {
    if (quit) break;
    await act(step);
    await m.idle();
    frames.push({ screen: screen(m).lines.join("\n"), title: "", cursor: null, log: log.splice(0), quit });
  }
  return frames;

  async function act(step: Step): Promise<void> {
    if ("resize" in step) m.resize(...step.resize);
    else if ("key" in step) m.key({ name: step.key, text: step.key === "space" ? " " : [...step.key].length === 1 ? step.key : "" });
    else if ("text" in step) for (const char of step.text) { m.key({ name: char === " " ? "space" : char, text: char }); await m.idle(); }
    else if ("paste" in step) m.paste(step.paste);
    else if ("wheel" in step) m.wheel(4, step.wheel);
    else if ("click" in step) m.mouse("press", ...step.click);
    else if ("wait" in step) now += step.wait;
    else if ("tick" in step) m.tick();
    else if ("view" in step) view = structuredClone(step.view);
    else if ("fail" in step) fail = step.fail;
    else if ("apply" in step) apply = step.apply;
    else if ("review" in step) review = step.review;
    else found = step.found;
  }
}
