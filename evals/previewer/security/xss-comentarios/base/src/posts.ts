import { escapeHtml, page } from "./html.ts";

export type Post = { id: number; title: string; body: string; author: string };

export class Blog {
  readonly posts = new Map<number, Post>();

  add(post: Post): void {
    this.posts.set(post.id, post);
  }
}

export function renderPost(post: Post): string {
  const paragraphs = post.body.split(/\n{2,}/).map((text) => `<p>${escapeHtml(text)}</p>`).join("");
  return page(post.title, `<article><h1>${escapeHtml(post.title)}</h1><p class="by">${escapeHtml(post.author)}</p>${paragraphs}</article>`);
}
