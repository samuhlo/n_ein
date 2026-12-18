import { Blog, renderPost } from "./posts.ts";

const html = (status: number, body: string): Response => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });

export async function handle(blog: Blog, request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  const id = Number(pathname.match(/^\/posts\/(\d+)$/)?.[1]);
  const post = blog.posts.get(id);
  if (post && request.method === "GET") return html(200, renderPost(post));
  return html(404, "<p>No existe.</p>");
}
