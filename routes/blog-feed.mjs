import { Router } from "express";
import { blogPosts } from "../lib/blog.mjs";

export const blogFeedRouter = Router();
const title = "Is SEPTA Fucked? Blog";
const feedSize = 20;
const atomNamespace = "http://www.w3.org/2005/Atom";
const xmlDeclaration = '<?xml version="1.0" encoding="UTF-8"?>';
const xmlEntities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };

/**
 *
 * Replace characters disallowed by XML 1.0, then escape markup delimiters
 * so values can be embedded in either XML text or quoted attributes.
 *
 */
function xml(text) {
  return text.replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "\uFFFD")
    .replace(/[&<>"']/g, (character) => xmlEntities[character]);
}

/**
 *
 * Prepare the latest posts and absolute links shared by both feed formats.
 * Post fields containing text or URLs are already escaped for XML.
 *
 */
function feedData(request, path) {
  //
  // Use a canonical origin for each domain variant rather than reflecting
  // the request hostname into feed links and rendered post content.
  //
  const hostname = request.hostname?.toLowerCase();
  const origin = /^(?:www\.)?isseptafcked\.com$/.test(hostname)
    ? "https://www.isseptafcked.com"
    : "https://www.isseptafucked.com";
  //
  // The blog index is newest first. Escape rendered HTML as XML text so
  // feed readers receive it as HTML content rather than nested XML markup.
  //
  const posts = blogPosts.slice(0, feedSize).map((post) => ({
    title: xml(post.title),
    url: xml(new URL(post.url, origin).href),
    date: new Date(post.publishedAt),
    html: xml(post.renderFeedHtml(origin)),
  }));
  return { blog: `${origin}/blog`, self: `${origin}${path}`, posts };
}

blogFeedRouter.get("/rss.xml", (request, response) => {
  const { blog, self, posts } = feedData(request, "/rss.xml");
  const items = posts.map(({ title, url, date, html }) => `
    <item>
      <title>${title}</title>
      <link>${url}</link>
      <guid isPermaLink="true">${url}</guid>
      <pubDate>${date.toUTCString()}</pubDate>
      <description>${html}</description>
    </item>`).join("");

  response.type("application/rss+xml").send(`${xmlDeclaration}
<rss version="2.0" xmlns:atom="${atomNamespace}">
  <channel>
    <title>${title}</title>
    <link>${blog}</link>
    <description>Posts from the Is SEPTA Fucked? blog.</description>
    <atom:link rel="self" href="${self}" type="application/rss+xml" />${items}
  </channel>
</rss>`);
});

blogFeedRouter.get("/atom.xml", (request, response) => {
  const { blog, self, posts } = feedData(request, "/atom.xml");
  //
  // Atom requires a feed-level updated timestamp even when there are no
  // entries. The Unix epoch keeps the empty feed timestamp stable.
  //
  const updated = posts[0]?.date ?? new Date(0);
  const entries = posts.map(({ title, url, date, html }) => `
  <entry>
    <title>${title}</title>
    <link href="${url}" />
    <id>${url}</id>
    <published>${date.toISOString()}</published>
    <updated>${date.toISOString()}</updated>
    <content type="html">${html}</content>
  </entry>`).join("");

  response.type("application/atom+xml").send(`${xmlDeclaration}
<feed xmlns="${atomNamespace}">
  <title>${title}</title>
  <link href="${blog}" />
  <link rel="self" href="${self}" type="application/atom+xml" />
  <id>${blog}</id>
  <updated>${updated.toISOString()}</updated>
  <author><name>${title}</name></author>${entries}
</feed>`);
});
