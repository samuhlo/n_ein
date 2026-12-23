// [CHECK] Ejecuta un guion sobre el launcher, sin red ni terminal, y recoge cada pantalla.
import { painter } from "../../session/src/paint.ts";
import { Launcher } from "../../launcher/src/launcher.ts";
import { screen } from "../../launcher/src/screen.ts";
import type { Found } from "../../launcher/src/update.ts";
import type { Frame } from "../screens.ts";
import type { Script, Step } from "./scripts.ts";

export async function play(script: Script): Promise<Frame[]> {
  let now = Date.UTC(2026, 11, 11, 9), quit = false;
  const log: string[] = [], waiting: ((found: Found | undefined) => void)[] = [];
  const l = new Launcher({
    now: () => now, cycleLang: () => [], leave: (action) => { quit = true; if (action) log.push(`abre ${action}`); },
    check: (force) => { if (force) log.push("comprueba"); return new Promise((resolve) => { waiting.push(resolve); }); },
  }, structuredClone(script.state), script.view, script.intro);
  const p = painter(script.color), frames: Frame[] = [];
  l.start();
  for (const step of script.steps) {
    if (quit) break;
    await act(step);
    frames.push({ screen: screen(l, p).join("\n"), title: "", cursor: null, log: log.splice(0), quit });
  }
  return frames;

  async function answer(found: Found | undefined): Promise<void> {
    waiting.pop()?.(found);
    // Lo que contesta GitHub se aplica en cuanto se cumplen sus promesas.
    await Bun.sleep(0);
  }

  async function act(step: Step): Promise<void> {
    if ("resize" in step) l.resize(...step.resize);
    else if ("key" in step) l.key(step.key);
    else if ("text" in step) for (const char of step.text) l.key(char);
    else if ("wait" in step) { now += step.wait; l.tick(); }
    else if ("found" in step) await answer(step.found);
    else await answer(step.checked === "nada" ? undefined : step.checked);
  }
}
