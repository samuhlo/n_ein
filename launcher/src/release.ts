// =============================================================================
// [DATA] VERSIONES PUBLICADAS
// SemVer y las releases completas de un canal, de la más nueva a la más vieja.
// GitHub /latest excluye las alphas: no sirve para decidir la preview. Las
// mismas reglas que usa el instalador (go/internal/release).
// =============================================================================

const SYNTAX = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const NUMERIC = /^\d+$/;

export type Version = { core: string[]; pre: string; build: string };

export function parseVersion(text: string): Version | undefined {
  const [, major = "", minor = "", patch = "", pre = "", build = ""] = SYNTAX.exec(text) ?? [];
  // Un identificador numérico con cero inicial no es válido.
  if (!major || pre.split(".").some((part) => part.length > 1 && NUMERIC.test(part) && part.startsWith("0"))) return undefined;
  return { core: [major, minor, patch], pre, build };
}

const order = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** Los números se comparan por longitud para no desbordar con identificadores válidos grandes. */
const numberOrder = (a: string, b: string): number => a.length - b.length || order(a, b);

function partOrder(a: string, b: string): number {
  if (NUMERIC.test(a) && NUMERIC.test(b)) return numberOrder(a, b);
  if (NUMERIC.test(a) || NUMERIC.test(b)) return NUMERIC.test(a) ? -1 : 1;
  return order(a, b);
}

export function compareVersions(a: Version, b: Version): number {
  for (const [index, part] of a.core.entries()) {
    const found = numberOrder(part, b.core[index] ?? "");
    if (found) return found;
  }
  if (a.pre === b.pre) return 0;
  if (!a.pre || !b.pre) return a.pre ? -1 : 1;
  const left = a.pre.split("."), right = b.pre.split(".");
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    const found = partOrder(left[index]!, right[index]!);
    if (found) return found;
  }
  return left.length - right.length;
}

/** Si `next` es posterior a `current`; una versión que no se entiende no lo es. */
export function newer(next: string, current: string): boolean {
  const a = parseVersion(next), b = parseVersion(current);
  return a !== undefined && b !== undefined && compareVersions(a, b) > 0;
}

// -----------------------------------------------------------------------------
// GITHUB
// -----------------------------------------------------------------------------

type Published = { tag_name: string; draft: boolean; prerelease: boolean; assets?: { name: string }[] };
/** Lo que se lee de un issue: el cuerpo, donde el vigía de runtimes deja su marcador. */
export type Issue = { body: string | null; pull_request?: unknown };

const REPOSITORY = "samuhlo/n_ein";
const TIMEOUT_MS = 4_000;
const PAGES = 100;
export const releaseUrl = (version: string): string => `https://github.com/${REPOSITORY}/releases/tag/v${version}`;

async function api<T>(path: string): Promise<T> {
  const base = (process.env.N_EIN_RELEASE_API || `https://api.github.com/repos/${REPOSITORY}`).replace(/\/+$/, "");
  const response = await fetch(base + path, { headers: { accept: "application/vnd.github+json", "user-agent": "n-ein-installer" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`releases: HTTP ${response.status}`);
  return await response.json() as T;
}

/** La versión de una release si es de ese canal y trae lo que hace falta para instalarla aquí. */
function versionOf(release: Published, channel: string, platform: string): string | undefined {
  if (release.draft || !release.tag_name.startsWith("v")) return undefined;
  const version = release.tag_name.slice(1), parsed = parseVersion(version);
  if (!parsed || parsed.build || (parsed.pre ? "preview" : "stable") !== channel || release.prerelease !== (parsed.pre !== "")) return undefined;
  const archive = `n-ein-${version}-${platform}.tar.gz`, assets = new Set(release.assets?.map((asset) => asset.name));
  return assets.has(archive) && assets.has(`${archive}.sha256`) ? version : undefined;
}

const platform = `${process.platform}-${process.arch === "x64" ? "amd64" : process.arch}`;

/** Las versiones completas del canal para esta plataforma, de la más nueva a la más vieja. */
export async function publishedVersions(channel: string): Promise<string[]> {
  const found: string[] = [];
  for (let page = 1; page <= PAGES; page++) {
    const all = await api<Published[]>(`/releases?per_page=100&page=${page}`);
    found.push(...all.flatMap((release) => versionOf(release, channel, platform) ?? []));
    if (all.length < 100) return found.sort((a, b) => compareVersions(parseVersion(b)!, parseVersion(a)!));
  }
  throw new Error("demasiadas releases");
}

/** Los issues abiertos con esa etiqueta; la API también devuelve PR y se descartan. */
export async function openIssues(label: string): Promise<Issue[]> {
  return (await api<Issue[]>(`/issues?state=open&per_page=100&labels=${encodeURIComponent(label)}`)).filter((issue) => !issue.pull_request);
}

/** Un archivo de una versión publicada, sin pasar por la API de GitHub; vacío si no se pudo leer. */
export async function releaseFile(version: string, path: string): Promise<string> {
  const base = (process.env.N_EIN_RELEASE_RAW || `https://raw.githubusercontent.com/${REPOSITORY}`).replace(/\/+$/, "");
  try {
    const response = await fetch(`${base}/v${version}/${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    return response.ok ? await response.text() : "";
  } catch { return ""; }
}
