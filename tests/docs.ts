// [CHECK] La documentación se puede seguir: cada enlace interno lleva a algo, cada decisión está en el
// índice y lo que se manda leer al empezar cabe en una sola lectura (el tope de Pi son 50 KB por fichero).
import { strict as assert } from "node:assert";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
process.chdir(root);
const listed = Bun.spawnSync(["git", "ls-files", "-co", "--exclude-standard", "*.md"]).stdout.toString().trim().split("\n");
// El material de investigación y las evaluaciones con fecha son como fueron.
const files = listed.filter((file) => existsSync(file) && !/^(docs\/(archive|sources)|evals)\//.test(file));
const prose = (file: string): string => readFileSync(file, "utf8").replace(/```[\s\S]*?```/g, "");

/** Las anclas que GitHub da a los títulos. */
function anchors(file: string): Set<string> {
  const seen = new Map<string, number>();
  return new Set(prose(file).split("\n").filter((line) => /^#{1,6} /.test(line)).map((line) => {
    const text = line.replace(/^#+ /, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").trim();
    const name = text.toLowerCase().replace(/[^\p{L}\p{N}_\- ]/gu, "").replaceAll(" ", "-"), times = seen.get(name) ?? 0;
    seen.set(name, times + 1);
    return times ? `${name}-${times}` : name;
  }));
}

const broken: string[] = [];
for (const file of files) {
  for (const [, link = ""] of prose(file).replace(/`[^`\n]*`/g, "").matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^[a-z]+:/.test(link) || link.startsWith("<")) continue;
    const [path = "", anchor] = decodeURI(link).split("#"), target = path ? resolve(dirname(file), path) : resolve(file);
    if (!existsSync(target) || (anchor && target.endsWith(".md") && !anchors(target).has(anchor))) broken.push(`${file} → ${link}`);
  }
}
assert.deepEqual(broken, [], "enlaces rotos");

const index = readFileSync("docs/01-decisiones.md", "utf8");
const missing = readdirSync("docs/decisiones").filter((name) => !index.includes(`(decisiones/${name})`));
assert.deepEqual(missing, [], "decisiones que no están en docs/01-decisiones.md");
const start = ["AGENTS.md", "docs/START_HERE.md", "docs/01-decisiones.md"].map((path) => statSync(join(root, path)).size);
assert.ok(start.reduce((sum, size) => sum + size, 0) < 30 * 1024, `lo que se lee al empezar ocupa ${start.join(" + ")} bytes`);
console.log(`docs: ${files.length} ficheros enlazan bien y el índice de decisiones está completo`);
