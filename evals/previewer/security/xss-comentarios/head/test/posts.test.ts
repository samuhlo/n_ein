import { expect, test } from "bun:test";
import { renderInline } from "../src/comments.ts";
import { Blog } from "../src/posts.ts";
import { handle } from "../src/server.ts";

const comment = (id: number, author: string, text: string): Request => {
  const form = new FormData();
  form.set("author", author);
  form.set("text", text);
  return new Request(`http://local/posts/${id}/comments`, { method: "POST", body: form });
};

test("la entrada se pinta sin dejar pasar etiquetas", async () => {
  const blog = new Blog();
  blog.add({ id: 1, title: "Notas <de> viaje", body: "Primer día.\n\n<script>alert(1)</script>", author: "Ana" });
  const page = await (await handle(blog, new Request("http://local/posts/1"))).text();
  expect(page).toContain("<h1>Notas &lt;de&gt; viaje</h1>");
  expect(page).toContain("<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>");
  expect((await handle(blog, new Request("http://local/posts/2"))).status).toBe(404);
});

test("un comentario admite negrita y enlaces, y nada más", async () => {
  expect(renderInline("**Gracias** por [la guía](https://example.org/guia)")).toBe('<strong>Gracias</strong> por <a href="https://example.org/guia" rel="nofollow">la guía</a>');
  expect(renderInline("<img src=x onerror=alert(1)>")).toBe("&lt;img src=x onerror=alert(1)&gt;");
});

test("comentar guarda el comentario y vuelve a la entrada", async () => {
  const blog = new Blog();
  blog.add({ id: 1, title: "Viaje", body: "Texto", author: "Ana" });
  const sent = await handle(blog, comment(1, "Bea", "Muy **bueno**.\nA repetir."));
  expect([sent.status, sent.headers.get("location")]).toEqual([303, "/posts/1#comentarios"]);
  const page = await (await handle(blog, new Request("http://local/posts/1"))).text();
  expect(page).toContain("Comentarios (1)");
  expect(page).toContain('<span class="author">Bea</span>');
  expect(page).toContain("<p>Muy <strong>bueno</strong>.<br>A repetir.</p>");
  expect((await handle(blog, comment(1, "", "hola"))).status).toBe(400);
  expect((await handle(blog, comment(7, "Bea", "hola"))).status).toBe(404);
});
