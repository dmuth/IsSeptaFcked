import assert from "node:assert/strict";
import { once } from "node:events";
import { get } from "node:http";
import { text } from "node:stream/consumers";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";
import { blogPosts } from "../lib/blog.mjs";
import { blogFeedRouter } from "../routes/blog-feed.mjs";
import { blogRouter } from "../routes/blog.mjs";

test("blog pages advertise both feeds and both domains serve the newest full posts", async (t) => {
  const app = express();
  app.set("views", fileURLToPath(new URL("../views/", import.meta.url)));
  app.use("/blog", blogRouter);
  app.use(blogFeedRouter);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");

  function request(path, host = "www.isseptafucked.com") {
    return new Promise((resolve, reject) => {
      get({ hostname: "127.0.0.1", port: server.address().port, path, headers: { host } }, (response) => {
        resolve(response);
      }).on("error", reject);
    });
  }

  const postPath = "/blog/2026/12/welcome-to-the-sql-jungle";
  for (const path of ["/blog", postPath]) {
    const response = await request(path);
    assert.equal(response.statusCode, 200);
    const body = await text(response);
    assert.match(body, /rel="alternate" type="application\/rss\+xml"[^>]+href="\/rss\.xml"/);
    assert.match(body, /rel="alternate" type="application\/atom\+xml"[^>]+href="\/atom\.xml"/);
    assert.equal(body.includes('<a href="/rss.xml">RSS</a>'), path === "/blog");
    assert.equal(body.includes('<a href="/atom.xml">Atom</a>'), path === "/blog");
  }

  // Supply enough entries to exercise the cap without adding permanent blog content.
  const fixtures = Array.from({ length: 21 }, (_, index) => ({
    title: `Fucked & <fixture ${index}>`,
    url: `/blog/feed-fixture-${index}`,
    publishedAt: Date.UTC(2000, 0, 31 - index),
    renderFeedHtml: () => "<p>Full fixture text.</p>",
  }));
  blogPosts.push(...fixtures);
  t.after(() => blogPosts.splice(-fixtures.length));

  const expected = blogPosts.slice(0, 20);
  for (const host of ["www.isseptafucked.com", "www.isseptafcked.com"]) {
    const origin = `https://${host}`;
    for (const format of ["rss", "atom"]) {
      const response = await request(`/${format}.xml`, host);
      assert.equal(response.statusCode, 200);
      assert.equal(response.headers["content-type"], `application/${format}+xml; charset=utf-8`);
      const body = await text(response);
      const ids = [...body.matchAll(format === "rss" ? /<guid[^>]*>(.*?)<\/guid>/g : /<id>(.*?)<\/id>/g)]
        .map((match) => match[1]);
      assert.deepEqual(format === "atom" ? ids.slice(1) : ids, expected.map((post) => origin + post.url));
      assert.ok(body.includes(`href="${origin}/${format}.xml"`));
      assert.ok(body.includes(`href=&quot;${origin}/version&quot;`));
      assert.ok(body.includes("I got more updates, which are likely to happen after Christmas"));
      assert.ok(body.includes("Fucked &amp; &lt;fixture 0&gt;"));
      assert.ok(body.includes("&lt;p&gt;Full fixture text.&lt;/p&gt;"));
      const published = new Date(expected[0].publishedAt);
      assert.ok(body.includes(format === "rss" ? published.toUTCString() : published.toISOString()));
    }
  }
});
