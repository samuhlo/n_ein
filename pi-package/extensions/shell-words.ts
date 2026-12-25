// =============================================================================
// [CORE] PARTIR UN COMANDO DE SHELL
// Separa una orden en comandos simples y dice qué programa ejecuta cada uno.
// No interpreta shell: ni variables, ni sustituciones, ni funciones.
// =============================================================================
import { basename } from "node:path";

/** Un comando simple y el operador que lo une con el anterior. */
export type Segment = { words: string[]; after: string };

const OPERATORS = [";", "&&", "||", "|&", "|", "&", "\n", "(", ")", "`"];
const WRAPPERS = new Set(["sudo", "env", "command", "exec", "nohup", "time", "nice", "xargs", "timeout"]);
// Van delante de un comando sin serlo: `do rm …`, `then git …`.
export const KEYWORDS = new Set(["do", "then", "else", "elif", "if", "while", "until", "!", "{"]);

/** Palabras de cada comando simple, con las comillas resueltas y los operadores como frontera. */
export function segments(command: string): Segment[] {
  const result: Segment[] = [];
  let after = "";
  let words: string[] = [];
  let word = "";
  let started = false;
  let quote: "'" | '"' | null = null;
  const endWord = () => {
    if (started) words.push(word);
    word = "";
    started = false;
  };
  const endSegment = () => {
    endWord();
    if (words.length) { result.push({ words, after }); after = ""; }
    words = [];
  };
  for (let i = 0; i < command.length; i++) {
    const char = command[i]!;
    if (quote) {
      if (char === quote) quote = null;
      else if (char === "\\" && quote === '"' && i + 1 < command.length) word += command[++i];
      else word += char;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      started = true;
      continue;
    }
    if (char === "\\" && i + 1 < command.length) {
      word += command[++i];
      started = true;
      continue;
    }
    const operator = OPERATORS.find((op) => command.startsWith(op, i));
    if (operator) {
      endSegment();
      after += operator;
      i += operator.length - 1;
      continue;
    }
    if (char === " " || char === "\t") {
      endWord();
      continue;
    }
    word += char;
    started = true;
  }
  endSegment();
  return result;
}

/** El comando real tras asignaciones y envoltorios como `sudo` o `env`. */
export function program(words: string[]): { name: string; args: string[] } | undefined {
  let index = 0, wrapped = false;
  while (index < words.length) {
    const word = words[index]!;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(word) || KEYWORDS.has(word)) index++;
    else if (WRAPPERS.has(basename(word))) wrapped = ++index > 0;
    // Las opciones del envoltorio, con su valor: `nice -n 5`, `timeout -k 2 10s`, `sudo -u root`.
    else if (wrapped && (word.startsWith("-") || /^-[ug]$/.test(words[index - 1]!) || /^\d+(\.\d+)?[smhd]?$/.test(word))) index++;
    else break;
  }
  const name = words[index];
  return name === undefined ? undefined : { name: basename(name), args: words.slice(index + 1) };
}

export const shortFlags = (args: string[]) => args.filter((arg) => /^-[A-Za-z]+$/.test(arg)).join("");
export const has = (args: string[], ...names: string[]) => args.some((arg) => names.some((name) => arg === name || arg.startsWith(`${name}=`)));
