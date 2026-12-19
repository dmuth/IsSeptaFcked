import { readFileSync } from "node:fs";
import MarkdownIt from "markdown-it";

export const markdown = new MarkdownIt({ html: false });

export const faqHtml = markdown.render(readFileSync(new URL("../content/faq.md", import.meta.url), "utf8"));
export const apiHtml = markdown.render(readFileSync(new URL("../content/api.md", import.meta.url), "utf8"));
