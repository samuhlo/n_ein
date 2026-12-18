import { expect, test } from "bun:test";
import { Blog } from "../src/posts.ts";
import { handle } from "../src/server.ts";

test("la entrada se pinta sin dejar pasar etiquetas", async () => {
  const blog = new Blog();
  blog.add({ id: 1, title: "Notas <de> viaje", body: "Primer día.\n\n<script>alert(1)</script>", author: "Ana" });
  const page = await (await handle(blog, new Request("http://local/posts/1"))).text();
  expect(page).toContain("<h1>Notas &lt;de&gt; viaje</h1>");
  expect(page).toContain("<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>");
  expect((await handle(blog, new Request("http://local/posts/2"))).status).toBe(404);
});
