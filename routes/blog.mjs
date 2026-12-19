import { Router } from "express";
import { blogAssets, blogPosts, blogPostsByUrl } from "../lib/blog.mjs";
import { filter, is_sfw } from "../lib/sfw.mjs";
import { isProductionEnv } from "../lib/util.mjs";

export const blogRouter = Router();
const pageSize = 10;

function render(request, response, posts, post = null, newer = null, older = null) {
  const titleHome = "Is SEPTA Fucked?";
  const title = `${post?.title ?? "Blog"} - ${titleHome}`;
  const isSfw = is_sfw(request);

  response.render("layout.ejs", {
    page: "blog",
    section: "blog",
    title_home: titleHome,
    title: isSfw ? filter(title) : title,
    production: isProductionEnv(),
    is_sfw: isSfw,
    uri: request.originalUrl,
    posts,
    post,
    newer,
    older,
  });
}

blogRouter.get("/", (request, response, next) => {
  const page = request.query.page ?? "1";
  if (typeof page !== "string" || !/^[1-9]\d*$/.test(page)) return next();

  const number = Number(page);
  const lastPage = Math.max(1, Math.ceil(blogPosts.length / pageSize));
  if (number > lastPage) return next();

  const start = (number - 1) * pageSize;
  const newer = number === 2 ? "/blog" : number > 2 ? `/blog?page=${number - 1}` : null;
  const older = number < lastPage ? `/blog?page=${number + 1}` : null;
  render(request, response, blogPosts.slice(start, start + pageSize), null, newer, older);
});

blogRouter.get(/.+/, (request, response, next) => {
  const url = `/blog${request.path}`;
  const post = blogPostsByUrl.get(url.replace(/\/$/, ""));
  if (post) return render(request, response, [post], post);

  const asset = blogAssets.get(url);
  if (!asset) return next();
  response.set("Content-Security-Policy", "sandbox; default-src 'none'");
  response.set("X-Content-Type-Options", "nosniff");
  response.sendFile(asset);
});
