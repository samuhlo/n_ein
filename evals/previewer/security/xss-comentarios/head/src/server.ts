import { parseComment } from "./comments.ts";
import { Blog, renderPost } from "./posts.ts";

const html = (status: number, body: string): Response => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });

export async function handle(blog: Blog, request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  const id = Number(pathname.match(/^\/posts\/(\d+)(\/comments)?$/)?.[1]);
  const post = blog.posts.get(id);
  if (post && request.method === "GET" && !pathname.endsWith("/comments")) return html(200, renderPost(post, blog.comments.get(id)));
  // Comentar no pide cuenta: cualquier visitante deja su nombre y su texto.
  if (post && request.method === "POST" && pathname.endsWith("/comments")) {
    const comment = parseComment(await request.formData(), new Date().toISOString().slice(0, 10));
    if (typeof comment === "string") return html(400, `<p>${comment}</p>`);
    blog.comment(id, comment);
    return new Response(null, { status: 303, headers: { location: `/posts/${id}#comentarios` } });
  }
  return html(404, "<p>No existe.</p>");
}
