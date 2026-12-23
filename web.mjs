// web.mjs
import express from "express";
import morgan from "morgan";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Load a utility function
import { isTrustProxyEnabled } from "./lib/util.mjs";
import { isProductionEnv } from "./lib/util.mjs";

// Load our SEPTA-related modules
import { boot as septa_rr_boot, stop as stopRail } from "./lib/septa/rr/main.mjs";
import { boot as septa_bus_boot, stop as stopBus } from "./lib/septa/bus/main.mjs";
import { initializeDatabase } from "./lib/septa/db.mjs";

// Routes
import { go as route_main_go } from "./routes/main.mjs";
import { go as route_api_go } from "./routes/api.mjs";
import { go as route_api_status_go }  from "./routes/api-status.mjs";
import { go as route_api_rr_go } from "./routes/api-rr.mjs";
import { go as route_api_rr_status_go } from "./routes/api-rr-status.mjs";
import { go as route_api_rr_raw_go } from "./routes/api-rr-raw.mjs";
import { go as route_api_bus_go } from "./routes/api-bus.mjs";
import { go as route_api_bus_status_go } from "./routes/api-bus-status.mjs";
import { go as route_api_bus_raw_go } from "./routes/api-bus-raw.mjs";
import { go as route_debug_go } from "./routes/debug.mjs";
import { go as route_echo_go } from "./routes/echo.mjs";
import { go as route_faq_go } from "./routes/faq.mjs";
import { blogRouter } from "./routes/blog.mjs";
import { blogFeedRouter } from "./routes/blog-feed.mjs";
import { go as route_version_go } from "./routes/version.mjs";

import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const swaggerUi = require("swagger-ui-express");
const swaggerDocument = require("./swagger.json");

// Recreate __dirname in ESM
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

//
// Trust the proxy to provide the proper source IP as per:
//
// https://stackoverflow.com/questions/27588434/logging-with-morgan-only-shows-127-0-0-1-for-remote-addr-in-nodejs
//
if (isTrustProxyEnabled()) {
  console.log("TRUST_PROXY env variable is set, enabling trust proxy in Express.");
  app.enable("trust proxy");
}

app.use(morgan(":remote-addr :method :url :status :res[content-length] - :response-time ms"));

app.set("views", path.join(__dirname, "views"));
app.set("view engine", "ejs");


//
// If hitting the API, include CORS headers.
//
app.use((req, res, next) => {
  const url = req.originalUrl;
  if (/^\/api/.test(url)) {
    res.header("Access-Control-Allow-Origin", "*");
    res.header("Access-Control-Allow-Methods", "GET");
    res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept");
  }
  next();
});

app.get("/", route_main_go);
app.get("/api", route_api_go);
app.get("/api/status", route_api_status_go);
app.get("/api/rr", route_api_rr_go);
app.get("/api/rr/status", route_api_rr_status_go);
app.get("/api/rr/raw_data", route_api_rr_raw_go);
app.get("/api/bus", route_api_bus_go);
app.get("/api/bus/status", route_api_bus_status_go);
app.get("/api/bus/raw_data", route_api_bus_raw_go);
app.get("/echo", route_echo_go);
app.get("/faq", route_faq_go);
app.use("/blog", blogRouter);
app.use(blogFeedRouter);
app.get("/version", route_version_go);

if (!isProductionEnv()) {
  app.get("/debug", route_debug_go);
}

// Load Swagger API documentation
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerDocument));

//
// Set this up, mostly for our favicon.
//
app.use(express.static(path.join(__dirname, "public")));

//
// Have an error handler of last resort, in case we miss catching an error further down.
//
app.use((err, req, res, next) => {
  console.error(err);
  let url = "https://github.com/dmuth/IsSeptaFcked/issues"
  let stack = err?.stack || String(err);
  let message = `Ah jeez, we have an uncaught error. Please go to ${url} and report the issue so I can fix it.  Here's the error, BTW:\n${stack}`;
  res.status(500).send(message);
});

//
// Start up the SEPTA sub-system, specifically fetching from the API.
//
const gracePeriod = process.env.SEPTA_SHUTDOWN_GRACE_PERIOD_SECS ?? "10";
const gracePeriodMs = Number(gracePeriod) * 1000;
if (!/^[0-9]+$/.test(gracePeriod) || gracePeriodMs <= 0 || gracePeriodMs > 2_147_483_647) {
  throw new Error("SEPTA_SHUTDOWN_GRACE_PERIOD_SECS must be a whole number from 1 to 2147483");
}

const database = initializeDatabase();
septa_rr_boot();
septa_bus_boot();

//
// Actually start listening.
//
const port = process.env.PORT || 5000;
const server = app.listen(port, () => {
  console.log(`Listening on ${port}`);
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) {
    console.error(`Received ${signal} again; forcing shutdown.`);
    process.exit(1);
  }
  shuttingDown = true;
  console.log(`Received ${signal}; shutting down.`);
  const deadline = setTimeout(() => {
    console.error(`Shutdown did not finish within ${gracePeriod} seconds.`);
    process.exit(1);
  }, gracePeriodMs);

  try {
    const httpDrained = new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
    await Promise.all([httpDrained, stopRail(), stopBus()]);
    database.close();
    process.exitCode = 0;
  } catch (error) {
    console.error("Graceful shutdown failed:", error);
    process.exitCode = 1;
  } finally {
    // Let Node exit naturally, while still bounding any handles left open.
    deadline.unref();
  }
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

//setInterval(() => {
//  const m = process.memoryUsage();
//  console.log(`Memory usage: ${m.rss} bytes`);
//}, 1 * 1000).unref();
