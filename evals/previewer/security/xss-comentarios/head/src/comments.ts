import { escapeHtml } from "./html.ts";

export type Comment = { author: string; text: string; date: string };

const MAX_TEXT = 2_000;

/** Negrita con `**texto**` y enlaces con `[texto](dirección)`; lo demás es texto llano. */
export function renderInline(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2" rel="nofollow">$1</a>');
}

export function renderComment(comment: Comment): string {
  const lines = comment.text.split(/\r?\n/).map(renderInline).join("<br>");
  return `<li class="comment"><span class="author">${comment.author}</span> <time>${escapeHtml(comment.date)}</time><p>${lines}</p></li>`;
}

/** Valida lo que llega del formulario; devuelve el comentario o el motivo del rechazo. */
export function parseComment(form: FormData, date: string): Comment | string {
  const author = String(form.get("author") ?? "").trim();
  const text = String(form.get("text") ?? "").trim();
  if (!author || author.length > 60) return "el nombre es obligatorio y cabe en 60 letras";
  if (!text || text.length > MAX_TEXT) return `el comentario es obligatorio y cabe en ${MAX_TEXT} letras`;
  return { author, text, date };
}
