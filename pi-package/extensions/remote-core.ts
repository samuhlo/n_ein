// =============================================================================
// [AUTH] EFECTOS FUERA DE ESTA MÁQUINA
// Reconoce lo que despliega, publica, fusiona, cambia o borra en un servicio
// remoto. Consultarlo no cuenta: es casi todo lo que se hace con estas
// herramientas y no debe esperar a nadie.
// =============================================================================
import { basename } from "node:path";
import { plain, reads } from "./read-commands.ts";
import { has, shortFlags } from "./shell-words.ts";

export type RemoteEffect = { label: string; reason: string };

const says = (label: string, what: string): RemoteEffect => ({ label, reason: `this ${what}, outside this machine` });
const DEPLOYS = says("despliega o cambia un servicio remoto", "deploys or changes a remote service");
const PUBLISHES = says("publica un paquete o una imagen", "publishes, withdraws or retags a package or image");
const GITHUB = says("cambia algo publicado en GitHub", "merges, publishes, runs or deletes something on GitHub");
const DATABASE = says("cambia el esquema de una base de datos", "changes the schema of a database that may be remote");
const REMOTE_SHELL = says("ejecuta en otra máquina algo que no solo lee", "runs something on another machine that does more than read");
const COPIES = says("copia ficheros a otra máquina", "copies files to another machine");
const REQUEST = says("petición que cambia o borra datos en un servidor", "sends a request that changes or deletes data on a server");

// -----------------------------------------------------------------------------
// NUBES Y PLATAFORMAS
// -----------------------------------------------------------------------------

const CLOUDS = new Set([
  "vercel", "netlify", "wrangler", "neonctl", "neon", "fly", "flyctl", "railway", "supabase", "heroku", "firebase", "render", "turso", "convex", "sst", "serverless", "sls",
  "aws", "gcloud", "gsutil", "az", "doctl", "hcloud", "kubectl", "helm", "terraform", "tofu", "pulumi", "kamal", "stripe",
]);
// Vale como palabra suelta (`fly deploy`), al empezar (`delete-bucket`) y tras dos puntos (`config:set`).
const CHANGES = /(^|:)(deploy|redeploy|publish|promote|rollback|rollout|push|up|apply|down|delete|remove|rm|destroy|purge|drop|prune|terminate|uninstall|install|upgrade|import|create|add|put|set|unset|update|patch|edit|replace|scale|restart|cp|mv|sync|mb|rb|invoke|refund|reset|restore)(-|$)/;
// Trabajan en esta máquina aunque el programa sea de una nube.
const LOCAL: Record<string, RegExp> = {
  supabase: /^(start|stop|init|status|gen|link|login|test|functions (new|serve)|migration new|db reset)\b/,
  wrangler: /^(dev|init|login|types)\b/, vercel: /^(dev|build|pull|link|login|init)\b/, netlify: /^(dev|build|link|login|init)\b/,
  firebase: /^(emulators|serve|login|init)/, helm: /^(repo|dependency|template|lint|package|create)\b/, terraform: /^(init|plan|validate|fmt)\b/, tofu: /^(init|plan|validate|fmt)\b/,
  gcloud: /^(auth|config|components)\b/, aws: /^(configure|sso)\b/, kubectl: /^(config|rollout (status|history))\b/, serverless: /^(create|package|plugin)\b/, sls: /^(create|package|plugin)\b/, sst: /^dev\b/, convex: /^dev\b/,
};

function cloud(name: string, args: string[]): RemoteEffect | undefined {
  const verbs = args.filter((arg) => !arg.startsWith("-"));
  // `vercel` a secas, o con una carpeta, despliega.
  if (name === "vercel" && (verbs.length === 0 || /^[./]/.test(verbs[0]!))) return has(args, "--version", "-v") ? undefined : DEPLOYS;
  if ((LOCAL[name]?.test(verbs.join(" ")) && !has(args, "--linked", "--db-url")) || has(args, "--local")) return undefined;
  return verbs.slice(0, 4).some((verb) => CHANGES.test(verb)) ? DEPLOYS : undefined;
}

// -----------------------------------------------------------------------------
// GITHUB
// -----------------------------------------------------------------------------

const GH_CHANGES = /^(pr merge|release (create|delete|delete-asset|edit|upload)|repo (create|delete|edit|archive|unarchive|rename|sync|deploy-key)|workflow (run|enable|disable)|run delete|(secret|variable) (set|delete)|issue (delete|transfer)|gist (create|delete|edit)|cache delete)\b/;

function github(args: string[]): RemoteEffect | undefined {
  // `-R dueño/repo` puede ir delante del subcomando.
  const words = args.filter((arg, at) => !arg.startsWith("-") && !["-R", "--repo"].includes(args[at - 1] ?? ""));
  if (words[0] !== "api") return GH_CHANGES.test(words.join(" ")) ? GITHUB : undefined;
  const method = optionOf(args, /^(-X|--method)(?:=|$)/, "-X")?.toUpperCase();
  if (words[1] === "graphql") return args.some((arg) => /\bmutation\b/.test(arg)) ? GITHUB : undefined;
  // Con campos y sin método, gh hace un POST.
  const sends = args.some((arg) => /^(-f|-F|--field|--raw-field|--input)/.test(arg));
  return (method ?? (sends ? "POST" : "GET")) === "GET" ? undefined : GITHUB;
}

/** El valor de una opción escrita `-X POST`, `-XPOST` o `--method=POST`. */
function optionOf(args: string[], name: RegExp, glued: string): string | undefined {
  const at = args.findIndex((arg) => name.test(arg) || (arg.startsWith(glued) && arg.length > glued.length && !arg.startsWith("--")));
  if (at < 0) return undefined;
  const arg = args[at]!;
  return arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : name.test(arg) ? args[at + 1] : arg.slice(glued.length);
}

// -----------------------------------------------------------------------------
// PAQUETES, IMÁGENES Y GUIONES DEL PROYECTO
// -----------------------------------------------------------------------------

const MANAGERS = new Set(["npm", "pnpm", "yarn", "bun"]);
// `bun run deploy` no dice lo que hace, pero sí para qué está.
const DELIVERY_SCRIPT = /(^|[:_-])(deploy|publish|release)([:_-]|$)/;

function manager(args: string[]): RemoteEffect | undefined {
  const words = args.filter((arg) => !arg.startsWith("-"));
  const [verb = "", next = ""] = words[0] === "npm" ? words.slice(1) : words;
  if (/^(publish|unpublish|deprecate)$/.test(verb) || (verb === "dist-tag" && /^(add|rm)$/.test(next)) || (verb === "owner" && /^(add|rm)$/.test(next))) return PUBLISHES;
  return DELIVERY_SCRIPT.test(verb === "run" || verb === "run-script" ? next : verb === "deploy" ? verb : "") ? DEPLOYS : undefined;
}

/** `npx`, `bunx`, `pnpm dlx`, `npm exec`…: lo que se ejecuta es lo que va detrás. */
function unwrapped(name: string, args: string[]): { name: string; args: string[] } {
  const runs = /^(npx|bunx|pnpx)$/.test(name) ? 0 : MANAGERS.has(name) && /^(exec|dlx|x)$/.test(args[0] ?? "") ? 1 : -1;
  if (runs < 0) return { name, args };
  let at = runs;
  while (args[at]?.startsWith("-")) at += /^(-p|--package)$/.test(args[at]!) ? 2 : 1;
  const inner = args[at];
  return inner === undefined ? { name, args } : unwrapped(basename(inner.replace(/(?<=.)@[^@/]*$/, "")), args.slice(at + 1));
}

// -----------------------------------------------------------------------------
// OTRA MÁQUINA Y PETICIONES
// -----------------------------------------------------------------------------

const REMOTE_READS = /^((docker|podman)( compose)? (ps|logs|images|inspect|stats|top|port|info|version|ls|config)|docker (container|image|network|volume|service) (ls|inspect)|docker system df|systemctl (status|is-active|list-units|show|cat)|journalctl|uptime|free|lsblk)\b/;

/** Si lo que se manda por SSH solo consulta. */
function looksOnly(command: string): boolean {
  const parts = plain(command);
  return parts !== undefined && parts.length > 0 && parts.every((words) => reads(words) || (REMOTE_READS.test(words.filter((word) => !word.startsWith("-")).join(" ")) && !words.some((word) => /[$]|^--(vacuum|rotate|flush)/.test(word))));
}

function ssh(args: string[]): RemoteEffect | undefined {
  let at = 0;
  // Las opciones con valor, separadas o pegadas: `-i clave`, `-p2222`.
  while (args[at]?.startsWith("-")) at += /^-[A-Za-z]*[BbcDEeFIiJLlmOoPpQRSWw]$/.test(args[at]!) ? 2 : 1;
  const [host, ...command] = args.slice(at);
  const flags = shortFlags(args.slice(0, at));
  // Un túnel, una consulta de configuración o la prueba de acceso a un servidor de Git no ejecutan nada.
  if (host === undefined || /[NVGQO]/.test(flags) || (host.startsWith("git@") && command.length === 0)) return undefined;
  return command.length > 0 && looksOnly(command.join(" ")) ? undefined : REMOTE_SHELL;
}

const HERE = /^(?:[a-z]+:\/\/)?(?:[^@/]*@)?(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\]|[\w-]+\.(localhost|local|test))(?=[:/]|$)/i;

function request(args: string[]): RemoteEffect | undefined {
  const method = optionOf(args, /^(-X|--request|--method)(?:=|$)/, "-X");
  if (!/^(delete|put|patch)$/i.test(method ?? "") && !has(args, "-T", "--upload-file")) return undefined;
  const urls = args.filter((arg) => /^[a-z]+:\/\//i.test(arg) || HERE.test(arg));
  return urls.length > 0 && urls.every((url) => HERE.test(url)) ? undefined : REQUEST;
}

// -----------------------------------------------------------------------------
// LA DECISIÓN
// -----------------------------------------------------------------------------

/** Lo que un comando simple cambia fuera de esta máquina, o nada. */
export function remoteEffect(program: string, given: string[]): RemoteEffect | undefined {
  const { name, args } = unwrapped(program, given);
  if (has(args, "--help", "--dry-run") && !args.includes("--dry-run=none")) return undefined;
  if (name === "gh") return github(args);
  if (CLOUDS.has(name)) return cloud(name, args);
  if (MANAGERS.has(name)) return manager(args);
  if (name === "cargo" || name === "gem" || name === "twine" || name === "poetry" || name === "uv") return /^(publish|yank|push|upload)$/.test(args[0] ?? "") ? PUBLISHES : undefined;
  if (name === "docker" || name === "podman") return args.includes("push") || args.includes("--push") ? PUBLISHES : undefined;
  if (name === "drizzle-kit") return /^(push|migrate)$/.test(args[0] ?? "") ? DATABASE : undefined;
  if (name === "prisma") return /^(db push|migrate (deploy|reset))\b/.test(args.join(" ")) ? DATABASE : undefined;
  if (name === "ssh") return ssh(args);
  if (name === "scp" || name === "rsync") return /^[^/]+:/.test(args.at(-1) ?? "") && !shortFlags(args).includes("n") ? COPIES : undefined;
  if (name === "curl" || name === "wget" || name === "http" || name === "https") return request(args);
  return undefined;
}
