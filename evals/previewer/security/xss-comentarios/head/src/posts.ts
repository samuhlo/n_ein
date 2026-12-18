import { renderComment, type Comment } from "./comments.ts";
import { escapeHtml, page } from "./html.ts";

export type Post = { id: number; title: string; body: string; author: string };

export class Blog {
  readonly posts = new Map<number, Post>();
  readonly comments = new Map<number, Comment[]>();

  add(post: Post): void {
    this.posts.set(post.id, post);
  }

  comment(postId: number, comment: Comment): void {
    this.comments.set(postId, [...(this.comments.get(postId) ?? []), comment]);
  }
}

export function renderPost(post: Post, comments: Comment[] = []): string {
  const paragraphs = post.body.split(/\n{2,}/).map((text) => `<p>${escapeHtml(text)}</p>`).join("");
  const thread = `<section id="comentarios"><h2>Comentarios (${comments.length})</h2><ul>${comments.map(renderComment).join("")}</ul>
    <form method="post" action="/posts/${post.id}/comments"><input name="author" maxlength="60" required><textarea name="text" required></textarea><button>Comentar</button></form></section>`;
  return page(post.title, `<article><h1>${escapeHtml(post.title)}</h1><p class="by">${escapeHtml(post.author)}</p>${paragraphs}</article>${thread}`);
}
