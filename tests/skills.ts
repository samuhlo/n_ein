import { strict as assert } from "node:assert";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const skillsDir = join(root, "pi-package/skills");

// Pi descarta en silencio una skill con frontmatter roto: se valida aquí para que falle en voz alta.
for (const name of readdirSync(skillsDir)) {
  const path = join(skillsDir, name, "SKILL.md");
  if (!statSync(join(skillsDir, name)).isDirectory()) continue;
  const text = readFileSync(path, "utf8");
  const frontmatter = text.split("---")[1];
  const meta = Bun.YAML.parse(frontmatter) as Record<string, unknown>;
  assert.equal(meta.name, name, `${name}: el nombre debe coincidir con la carpeta`);
  assert.ok(typeof meta.description === "string" && meta.description.length > 0 && meta.description.length <= 1024, `${name}: descripción ausente o larga`);
}

// vision solo la arranca el usuario: el modelo no ve su descripción, así que el flujo es lo único que le permite sugerirla.
const visionDir = join(skillsDir, "vision");
const vision = readFileSync(join(visionDir, "SKILL.md"), "utf8");
assert.equal(Bun.YAML.parse(vision.split("---")[1])["disable-model-invocation"], true, "vision: debe ser de invocación manual");
assert.match(readFileSync(join(root, "pi-package/flow.md"), "utf8"), /`vision`/, "flow.md debe sugerir vision");
// commit tampoco la lanza el modelo, para que nunca sustituya al commit por tarea; el flujo la sugiere ante cambios sueltos.
const commit = readFileSync(join(skillsDir, "commit", "SKILL.md"), "utf8");
assert.equal(Bun.YAML.parse(commit.split("---")[1])["disable-model-invocation"], true, "commit: debe ser de invocación manual");
assert.match(readFileSync(join(root, "pi-package/flow.md"), "utf8"), /suggest the `commit` skill/, "flow.md debe sugerir commit ante cambios sueltos");
// Los defectos que nadie pidió salen del código compartido que se tocó: el flujo y tdd piden probar que sigue igual.
const sharedCode = /shares the code you change \(options, parsers, helpers, validation\)/;
assert.match(readFileSync(join(root, "pi-package/flow.md"), "utf8"), sharedCode, "flow.md debe pedir sonda para lo que comparte el código tocado");
assert.match(readFileSync(join(skillsDir, "tdd", "SKILL.md"), "utf8"), sharedCode, "tdd debe pedir test para lo que comparte el código tocado");
// Las regresiones de redacción en prompts escapan a tests y lectores: la revisión compara frase a frase.
const review = readFileSync(join(skillsDir, "review", "SKILL.md"), "utf8");
for (const [rule, why] of [
  [/Set each removed or reworded sentence beside its base version/, "comparar cada frase quitada o reescrita"],
  [/a dropped condition or exception, a quantifier/, "señalar el matiz perdido"],
  [/a rule that became unconditional/, "señalar la regla que se vuelve absoluta"],
  [/apply each new sentence word for word, as a model would/, "leer la regla nueva como un modelo literal"],
] as const) assert.match(review, rule, `review: ${why}`);
// Un documento por encargo, solo cuando el trabajo no se retoma desde el diff, con el registro al final y un cierre que lo resume.
const flow = readFileSync(join(root, "pi-package/flow.md"), "utf8");
for (const [rule, why] of [
  [/cannot be resumed from the original request and `git diff` alone/, "la prueba de reanudación decide si hay documento"],
  [/`docs\/work\/<YYYY-MM-DD>-<short-name>\.md`/, "uno por encargo en docs/work"],
  [/Stable content first and the growing log last/, "el registro va al final"],
  [/`— espera: <who or what>`/, "las tareas en espera se marcan"],
  [/`— descartada: <reason>`/, "las descartadas se marcan y no cuentan"],
  [/move the file to `docs\/work\/closed\/`/, "el cierre lo resume y lo archiva"],
  [/read the active work document up to its log/, "al retomar se lee hasta el registro"],
] as const) assert.match(flow, rule, `flow.md: ${why}`);
// El riesgo se declara siempre, y solo el alto lanza la revisión independiente: sin esperar, sin corregir por su cuenta y sin encadenar otra.
const previewer = readFileSync(join(skillsDir, "previewer/SKILL.md"), "utf8");
for (const [text, rule, why] of [
  [flow, /`Riesgo: <item> — <what it touches>`, or `Riesgo: ninguno`/, "la línea de riesgo cierra cada cambio de código"],
  [flow, /`Añadidos: <what> — <why>`, or `Añadidos: ninguno`/, "lo que nadie pidió se dice al cerrar"],
  [flow, /start p_reviewer after the last commit, without asking: `"\$N_EIN_ROOT\/bin\/n-ein-previewer" review --background --risk/, "el riesgo alto lanza el revisor"],
  [flow, /do not wait for it or poll it, and fix nothing it finds until the user says/, "ni espera ni corrige por su cuenta"],
  [flow, /those fixes do not launch another one/, "aplicar una revisión no encadena otra"],
  [flow, /asked not to review or not to spend, skip it/, "un límite del usuario manda"],
  [previewer, /review --background --risk/, "previewer: la orden en segundo plano"],
] as const) assert.match(text, rule, why);
assert.doesNotMatch(flow, /Never open it unasked/);
assert.doesNotMatch(flow, /read `WORK\.md` in full/, "flow.md ya no pide leer el documento entero");
// Una skill reparte su detalle en ficheros propios: un enlace que no llega a ninguno deja al agente sin él.
for (const name of readdirSync(skillsDir)) {
  for (const file of readdirSync(join(skillsDir, name)).filter((entry) => entry.endsWith(".md"))) {
    const prose = readFileSync(join(skillsDir, name, file), "utf8").replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
    for (const [, link] of prose.matchAll(/\]\(([^)#]+)\)/g)) {
      if (link && !link.includes(":")) assert.ok(statSync(join(skillsDir, name, link), { throwIfNoEntry: false })?.isFile(), `${name}/${file} enlaza ${link}, que no existe`);
    }
  }
}
// Las cadenas solo hacen falta en unas pocas revisiones: van aparte, y la skill dice cuándo abrirlas.
assert.match(readFileSync(join(skillsDir, "previewer/SKILL.md"), "utf8"), /chain[^\n]*\[CHAINS\.md\]\(CHAINS\.md\)/, "previewer señala las cadenas");
assert.match(readFileSync(join(skillsDir, "previewer/CHAINS.md"), "utf8"), /chain --file <path> --plan[^]*handoff --chain/, "CHAINS.md lleva la revisión y su traspaso");
// Los bocetos se abren desde disco y se guardan en el repositorio: el esqueleto no puede depender de la red.
const skeleton = readFileSync(join(visionDir, "skeleton.html"), "utf8");
assert.doesNotMatch(skeleton, /(?:src|href)\s*=\s*["']?(?:https?:)?\/\/|url\(\s*["']?(?:https?:)?\/\/|@import/i, "vision/skeleton.html carga recursos externos");
assert.match(skeleton, /<section class="sheet" id="[^"]+" data-tab="[^"]+">/, "vision/skeleton.html debe traer hojas de ejemplo");

// n_ein es un producto para cualquiera: lo que se instala habla del usuario, no de una persona concreta.
const shipped = ["pi-package", "bin", "previewer"].flatMap(function walk(dir: string): string[] {
  const full = join(root, dir);
  return readdirSync(full).flatMap((entry) => {
    const path = join(full, entry);
    return statSync(path).isDirectory() ? walk(relative(root, path)) : [path];
  });
});
// Las skills son de n_ein: la procedencia y las licencias de terceros viven solo en NOTICE.md.
const RETIRED = /\b(comment-style|logging-style|handoff-pi|diagnosing-bugs|code-review|codebase-design|domain-modeling|writing-for-agents|to-spec|to-tickets|wait-what|n_ein_worker)\b/;
for (const path of shipped) {
  const text = readFileSync(path, "utf8");
  const name = relative(root, path);
  assert.doesNotMatch(text, /\bSamu\b/, `${name} nombra a una persona concreta`);
  if (name !== "pi-package/NOTICE.md") {
    assert.doesNotMatch(text, /Gentle|Pocock|\bMatt\b|Horthy|show-me/, `${name} cita a terceros fuera de NOTICE.md`);
    assert.doesNotMatch(text, RETIRED, `${name} usa un nombre de skill o herramienta retirado`);
  }
}

// Desde el 14 de diciembre intent arranca solo ante una duda que cambia el resultado y pregunta con
// opciones para elegir: el flujo y la skill nombran la herramienta de cada runtime, y nada de lo
// que lee el modelo manda ya las preguntas a texto libre.
const intent = readFileSync(join(skillsDir, "intent", "SKILL.md"), "utf8");
const piOnly = readFileSync(join(root, "pi-package/pi-only.md"), "utf8");
const ask = readFileSync(join(root, "pi-package/extensions/ask.ts"), "utf8");
const router = readFileSync(join(root, "pi-package/extensions/router.ts"), "utf8");
for (const [text, rule, why] of [
  [flow, /Start `intent` yourself, without offering it first/, "flow.md: intent arranca sin ofrecerse"],
  [flow, /a decision that changes the result is still open/, "flow.md: ante una decisión abierta que cambia el resultado"],
  [flow, /the user's words show doubt/, "flow.md: ante la duda del usuario"],
  [flow, /`nein_ask` in Pi, `AskUserQuestion` in Claude/, "flow.md: nombra la herramienta de selección de cada runtime"],
  [flow, /A small clear change needs no design ceremony and goes straight to work/, "flow.md: lo pequeño y claro no se entrevista"],
  [intent, /^description: .*before building.*shows doubt/m, "intent: su descripción dice cuándo arranca solo"],
  [intent, /`nein_ask` in Pi, `AskUserQuestion` in Claude/, "intent: las rondas van por la herramienta de selección"],
  [intent, /your recommended one first/, "intent: la recomendación va la primera"],
  [intent, /candidate answers/, "intent: una pregunta abierta se convierte en opciones"],
  [intent, /resume building on the answers/, "intent: dentro de un encargo autorizado no pide otro permiso"],
  // Las decisiones pendientes van por el selector en cualquier momento, no solo antes de construir.
  [flow, /\*\*Decisions reach the user as a selection\.\*\*/, "flow.md: regla general de decisiones por selector"],
  [flow, /at the end of an investigation or a proposal/, "flow.md: también al cerrar una investigación o una propuesta"],
  [flow, /in that same turn/, "flow.md: en el mismo turno, sin dejarlas para después"],
  [flow, /the reply ends on the selection/, "flow.md: la respuesta termina en el selector"],
  // vision pregunta igual que intent: la regla de decisiones por selector no tiene excepciones por skill.
  [vision, /`nein_ask` in Pi, `AskUserQuestion` in Claude/, "vision: las rondas van por la herramienta de selección"],
  [vision, /confirmation through the selection tool/, "vision: el cierre también se elige"],
  // Cuándo cambiar de modelo lo dicen las propias herramientas; pi-only.md solo añade lo que ellas no cubren.
  [router, /Call before writing further when exploration reveals migrations or schema changes/, "nein_escalate dice cuándo"],
  [router, /two corrective attempts at the same problem brought no new evidence/, "nein_escalate: también tras dos intentos sin evidencia"],
  [router, /choose the class from the understood scope/, "nein_set_task: la clase sale del alcance entendido"],
  [piOnly, /stays selected for that job/, "pi-only.md: la elección manual se respeta"],
  [intent, /confirmation through the selection tool/, "intent: la confirmación también se elige"],
  [ask, /would otherwise end listing decisions or questions/, "nein_ask: dice cuándo usarla"],
] as const) assert.match(text, rule, why);
for (const [text, rule, why] of [
  [flow, /offer it and say which uncertainty/, "flow.md ya no ofrece intent y espera"],
  [piOnly, /open questions and the reasoning around them in text/, "pi-only.md ya no manda las preguntas abiertas a texto"],
  [ask, /Ask open questions and explanations in text/, "nein_ask ya no manda las preguntas abiertas a texto"],
  [vision, /each numbered with your recommendation underneath/, "vision ya no escribe las rondas en texto"],
  [piOnly, /migrations or schema changes/, "pi-only.md no repite cuándo escalar"],
  [intent, /or accepts your offer/, "intent ya no espera a que se acepte una oferta"],
] as const) assert.doesNotMatch(text, rule, why);

// Desde el 5 de octubre el recorrido no delega: nada de lo que lee el modelo nombra los roles.
for (const path of shipped.filter((p) => p.endsWith(".md") && !p.endsWith("NOTICE.md"))) {
  assert.doesNotMatch(readFileSync(path, "utf8"), /\bnein[-_](scout|worker|reviewer)\b/, `${relative(root, path)} nombra un rol retirado del recorrido`);
}
console.log("skills: frontmatter válido, sin nombres propios ni de terceros y sin nombres retirados");
