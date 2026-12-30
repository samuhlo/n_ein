// =============================================================================
// [CHECK] REVISA OTRA FAMILIA DE MODELO
// Quién escribió el código decide quién lo revisa. Se sabe por la sesión que
// lanza la revisión; sin ella, por la revisión anterior o por la tabla.
// =============================================================================
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AUTHOR_ENV } from "../pi-package/models.ts";
import { authorHere, familyOf, reviewersFor } from "../previewer/src/reviewer.ts";
import { piBinary } from "./pi-runtime.ts";

const root = resolve("."), area = mkdtempSync(join(tmpdir(), "nein-previewer-author-"));
process.env.N_EIN_MODELS_FILE = join(area, "models.json");
const OPUS = { model: "claude-bridge/claude-opus-5-6", thinking: "high" }, ASTRA = { model: "openai-codex/gpt-6.3-astra", thinking: "high" };
try {
  // [DATA] De qué familia es cada modelo
  assert.deepEqual(["claude-bridge/claude-opus-5-6", "anthropic/claude-sonnet-5-6", "openrouter/anthropic/claude-opus-5.6", "openai-codex/gpt-6.2-sol", "openai/gpt-6-luna", "nan/deepseek-v4", "nein/auto", ""].map(familyOf),
    ["claude", "claude", "claude", "gpt", "gpt", null, null, null]);

  // [DATA] Quién revisa a quién: primero la otra familia y, de respaldo, la que queda
  assert.deepEqual(reviewersFor(root, "claude-bridge/claude-opus-5-6"), [ASTRA, OPUS]);
  assert.deepEqual(reviewersFor(root, "openai-codex/gpt-6.2-sol"), [OPUS, ASTRA]);
  assert.deepEqual(reviewersFor(root, "nan/deepseek-v4"), [OPUS, ASTRA], "una tercera familia no se revisa a sí misma con ninguno");
  // Sin saber quién escribió, lo que la tabla usa para trabajar.
  assert.deepEqual(reviewersFor(root, null), [ASTRA, OPUS], "el paquete trabaja con Claude");
  writeFileSync(process.env.N_EIN_MODELS_FILE, JSON.stringify({ schema: 1, agents: { ordinario: { model: "openai-codex/gpt-6.2-sol", thinking: "medium" } }, reviewers: { claude: { model: "claude-bridge/claude-fable-5-2", thinking: "xhigh" } } }));
  assert.deepEqual(reviewersFor(root, null), [{ model: "claude-bridge/claude-fable-5-2", thinking: "xhigh" }, ASTRA], "models.json puede cambiar un revisor");
  rmSync(process.env.N_EIN_MODELS_FILE);

  // [DATA] Quién lanza la revisión
  assert.equal(authorHere({ [AUTHOR_ENV]: "openai-codex/gpt-6.2-sol", CLAUDECODE: "1" }), "openai-codex/gpt-6.2-sol");
  assert.equal(authorHere({ CLAUDECODE: "1" }), "claude-code/claude", "Claude Code no dice qué Claude es, pero es Claude");
  assert.equal(authorHere({}), null);

  // [FLOW] Con Pi real, una orden de bash ya sabe qué modelo la pide
  const cwd = join(area, "pi");
  mkdirSync(cwd);
  cpSync(join(root, "tests/fixtures/author-provider.ts"), join(cwd, "provider.ts"));
  const child = spawn(piBinary, ["-p", "--no-session", "--no-extensions", "--no-skills", "--no-themes", "--no-prompt-templates", "--no-context-files",
    "-e", join(root, "pi-package/extensions/author.ts"), "-e", join(root, "tests/fixtures/author-provider.ts"), "--model", "author-test/gpt-de-prueba", "quién eres"],
    { cwd, env: { ...process.env, PI_CODING_AGENT_DIR: join(cwd, "agent"), PI_OFFLINE: "1", PI_SKIP_VERSION_CHECK: "1", [AUTHOR_ENV]: "otro/heredado" }, stdio: ["ignore", "pipe", "pipe"] });
  let said = "";
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (part: string) => { said += part; });
  await new Promise((done) => child.once("close", done));
  assert.match(said, /AUTOR=author-test\/gpt-de-prueba/, said.slice(-1500));
  console.log("previewer author: familias, pareja, tabla y Pi real");
} finally {
  rmSync(area, { recursive: true, force: true });
}
