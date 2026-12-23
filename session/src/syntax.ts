// =============================================================================
// [UI] RESALTADO DE CÓDIGO
// Lo justo para leer un bloque o un fichero de un vistazo: comentarios, cadenas,
// números, palabras clave y tipos. No es un analizador: va línea a línea y por
// familias de lenguaje. Lo que no conoce se deja como está.
// =============================================================================
import { C, type Painter } from "./paint.ts";

export type Syntax = {
  line: string;
  open: string;
  shut: string;
  quotes: string;
  keywords: ReadonlySet<string>;
  types: ReadonlySet<string>;
  /** Compara las palabras clave sin distinguir mayúsculas, como SQL. */
  fold: boolean;
};
/** Recuerda de una línea a la siguiente si se está dentro de un comentario de bloque. */
export type Comment = { inside: boolean };

const words = (list: string): ReadonlySet<string> => new Set(list.split(/\s+/).filter(Boolean));

const curly: Syntax = {
  line: "//", open: "/*", shut: "*/", quotes: "\"'`", fold: false,
  keywords: words(`func function return if else for while do switch case default break continue range go defer
    select chan map var let const type struct interface class enum extends implements import export from package
    new delete try catch finally throw throws async await yield static public private protected readonly abstract
    fn impl trait match pub use mod mut ref self this super in of typeof instanceof as is void null nil undefined
    true false where loop unsafe namespace using template operator sizeof goto fallthrough`),
  types: words(`string int int8 int16 int32 int64 uint uint8 uint16 uint32 uint64 float32 float64 bool byte rune error
    any number boolean object never unknown symbol bigint char short long double float usize isize i8 i16 i32 i64 u8
    u16 u32 u64 f32 f64 str String Vec Option Result Promise Array Record`),
};
const hash: Syntax = {
  line: "#", open: "", shut: "", quotes: "\"'", fold: false,
  keywords: words(`def class return if elif else for while import from as with try except finally raise lambda yield
    pass None True False and or not in is async await global nonlocal del assert break continue then fi do done
    case esac function local export unset exit set end begin module require true false null yes no`),
  types: words("int str float bool list dict tuple set bytes object"),
};
const dashed: Syntax = {
  line: "--", open: "", shut: "", quotes: "\"'", fold: true,
  keywords: words(`select from where insert into values update set delete join inner left right outer full on as and or
    not null is in like between group by order having limit offset union all distinct create alter drop table index
    view primary key foreign references default constraint unique check begin commit rollback case when then else end
    exists returning with function local return if elseif for while do repeat until nil true false`),
  types: words(`integer int bigint smallint text varchar char boolean bool date timestamp timestamptz numeric decimal real
    json jsonb uuid serial bytea`),
};

const FAMILIES = new Map<string, Syntax>();
for (const [names, family] of [
  [`go golang ts tsx typescript js jsx javascript mjs cjs java c h cpp cc hpp cs rust rs swift kotlin kt kts
    css scss less php dart zig json jsonc json5 proto graphql gql scala groovy vue svelte`, curly],
  [`py python sh bash zsh fish shell yaml yml toml rb ruby dockerfile makefile mk env ini conf nix r pl perl
    tf hcl gitignore`, hash],
  ["sql psql lua hs haskell", dashed],
] as const) for (const name of words(names)) FAMILIES.set(name, family);

/** Busca la familia por la etiqueta de un bloque (```go) o por el nombre de un fichero. */
export function languageOf(name: string): Syntax | undefined {
  const wanted = name.trim().toLowerCase();
  const base = wanted.replace(/\/+$/, "").split("/").at(-1) ?? "";
  const dot = base.lastIndexOf(".");
  return FAMILIES.get(wanted) ?? FAMILIES.get(base) ?? (dot < 0 ? undefined : FAMILIES.get(base.slice(dot + 1)));
}

const IDENTIFIER = /[\p{L}_][\p{L}\p{Nd}_]*/uy;
const NUMBER = /\p{Nd}[\p{L}\p{Nd}_.]*/uy;

// Un `#` pegado a otra cosa no abre comentario: `$#`, un color, el ancla de una URL.
function opensComment(lang: Syntax, line: string, at: number): boolean {
  return line.startsWith(lang.line, at) && (lang.line !== "#" || at === 0 || /\s/.test(line[at - 1] ?? ""));
}

function stringEnd(line: string, at: number): number {
  const quote = line[at];
  let end = at + 1;
  while (end < line.length && line[end] !== quote) end += line[end] === "\\" ? 2 : 1;
  return Math.min(end + 1, line.length);
}

export function highlight(p: Painter, lang: Syntax | undefined, line: string, comment: Comment): string {
  if (!lang || !p.color) return p.fg(C.concrete, line);
  let out = "";
  let at = 0;
  const take = (color: string, end: number): void => { out += p.fg(color, line.slice(at, end)); at = end; };
  while (at < line.length) {
    if (comment.inside) {
      const end = line.indexOf(lang.shut, at);
      comment.inside = end < 0;
      take(C.syntaxComment, end < 0 ? line.length : end + lang.shut.length);
      continue;
    }
    if (lang.open && line.startsWith(lang.open, at)) { comment.inside = true; continue; }
    if (opensComment(lang, line, at)) { take(C.syntaxComment, line.length); continue; }
    if (lang.quotes.includes(line[at] ?? "")) { take(C.added, stringEnd(line, at)); continue; }
    NUMBER.lastIndex = at;
    const number = NUMBER.exec(line)?.[0];
    if (number) { take(C.yellowDim, at + number.length); continue; }
    IDENTIFIER.lastIndex = at;
    const word = IDENTIFIER.exec(line)?.[0];
    if (word) {
      const key = lang.fold ? word.toLowerCase() : word;
      take(lang.keywords.has(key) ? C.yellow : lang.types.has(key) ? C.syntaxType : C.concrete, at + word.length);
      continue;
    }
    const char = String.fromCodePoint(line.codePointAt(at) ?? 0);
    if (/\s/.test(char)) { out += char; at += char.length; } else take(C.syntaxPunct, at + char.length);
  }
  return out;
}

/** Pinta una línea de un diff por su primer signo: lo añadido, lo quitado y el contexto. */
export function diffLine(p: Painter, line: string): string {
  if (/^(\+\+\+|---)/.test(line)) return p.fg(C.muted, line);
  if (line.startsWith("@@")) return p.fg(C.faint, line);
  if (line.startsWith("+")) return p.fg(C.added, line);
  if (line.startsWith("-")) return p.fg(C.removed, line);
  return p.fg(C.muted, line);
}
