// [UI] Dice cómo abrir en la TUI las sesiones del banco, sin mezclarlas con las revisiones personales.
// Cada repositorio reconstruido está en su rama `change`: la TUI encuentra su sesión en el SQLite de la variante.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { ReviewStore } from "../../../previewer/src/store.ts";
import { buildView } from "../../../previewer/src/view-model.ts";

const root = resolve(import.meta.dir, "../../..");
const variant = process.argv[2] ?? "candidate";
if (!/^[a-z][a-z0-9-]*$/.test(variant)) throw new Error("variante inválida");
const folder = join(root, ".n_ein/prelo-bench-20261027", variant);
const db = join(folder, "previewer.db");
if (!existsSync(db)) throw new Error("no hay revisiones de esa variante");
const home = join(folder, "ui-home");
process.env.N_EIN_HOME = home;
process.env.N_EIN_CHANNEL = "dev";
const rows = readdirSync(folder).filter(n => /^pr-\d+\.json$/.test(n)).map(name => {
  const result = JSON.parse(readFileSync(join(folder, name), "utf8"));
  return { pr: result.pr as number, session: result.session.id as string };
}).sort((a, b) => a.pr - b.pr);
if (!rows.length) throw new Error("no hay revisiones exportadas para abrir");
const store = new ReviewStore(db);
try {
  for (const row of rows) {
    const view = buildView(store, row.session, { packageRoot: root, lang: "es" });
    if (!view?.run) throw new Error(`la revisión de la PR ${row.pr} no está completa`);
    console.log(`PR #${row.pr}: N_EIN_HOME=${home} N_EIN_CHANNEL=dev N_EIN_PREVIEWER_DB=${db} ${join(root, "dist/n-ein")} --root ${root} --project ${view.session.repo} previewer`);
  }
} finally {
  store.close();
}
