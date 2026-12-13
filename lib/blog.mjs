import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { markdown } from "./markdown.mjs";

const contentRoot = fileURLToPath(new URL("../content/blog/", import.meta.url));
const posts = new Map();
export const blogAssets = new Map();

function loadPost(filename, url) {
  const source = readFileSync(filename, "utf8").replace(/^\uFEFF/, "");
  const frontmatter = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source);
  if (!frontmatter) {
    throw new Error(`${filename}: expected a fenced YAML frontmatter block`);
  }
  let data;
  try {
    data = parse(frontmatter[1]);
  } catch (error) {
    throw new Error(`${filename}: invalid YAML frontmatter`, { cause: error });
  }
  const content = source.slice(frontmatter[0].length);
  const title = data?.title;
  const date = data?.date;
  const dateMatch = typeof date === "string" &&
    /^(\d{4}-\d{2}-\d{2})(?:T([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/.exec(date);
  if (typeof title !== "string" || !title.trim() || !dateMatch ||
      new Date(`${dateMatch[1]}T00:00:00Z`).toJSON()?.slice(0, 10) !== dateMatch[1]) {
    throw new Error(`${filename}: expected a title and an ISO date or timestamp with a timezone`);
  }
  const [, day, hour, minute] = dateMatch;
  const displayDate = hour ? `${day} ${hour}:${minute}` : day;

  const tokens = markdown.parse(content, {});
  const base = new URL(`${url}/`, "https://blog.invalid");
  for (const token of tokens) {
    for (const child of token.children ?? []) {
      const attribute = child.type === "link_open" ? "href" : "src";
      const target = child.attrGet(attribute);
      if (target && !/^(?:[/#]|[a-z][a-z\d+.-]*:)/i.test(target)) {
        const resolved = new URL(target, base);
        child.attrSet(attribute, resolved.pathname + resolved.search + resolved.hash);
      }
    }
  }

  return {
    url,
    title: title.trim(),
    date,
    displayDate,
    publishedAt: Date.parse(date),
    html: markdown.renderer.render(tokens, markdown.options, {}),
  };
}

function discover(directory, url, insidePost = false) {
  const entries = readdirSync(directory, { withFileTypes: true });
  if (url !== "/blog" && entries.some((entry) => entry.isFile() && entry.name === "index.md")) {
    posts.set(url, loadPost(path.join(directory, "index.md"), url));
    insidePost = true;
  }

  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const filename = path.join(directory, entry.name);
    const entryUrl = `${url}/${encodeURIComponent(entry.name)}`;
    if (entry.isDirectory()) {
      discover(filename, entryUrl, insidePost);
    } else if (insidePost && entry.isFile() && !/\.(?:md|markdown)$/i.test(entry.name)) {
      blogAssets.set(entryUrl, filename);
    }
  }
}

discover(contentRoot, "/blog");

export const blogPosts = Array.from(posts.values()).sort((a, b) =>
  b.publishedAt - a.publishedAt || a.url.localeCompare(b.url));
export const blogPostsByUrl = posts;
