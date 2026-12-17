import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";
import { set } from "../lib/data.mjs";
import { go as home } from "../routes/main.mjs";
import { go as combinedStatus } from "../routes/api-status.mjs";
import { go as busStatus } from "../routes/api-bus-status.mjs";
import { go as trainStatus } from "../routes/api-rr-status.mjs";
import { go as busRaw } from "../routes/api-bus-raw.mjs";
import { go as trainRaw } from "../routes/api-rr-raw.mjs";
import { go as debug } from "../routes/debug.mjs";

test("existing routes read startup and published train and bus status", async (t) => {
	const app = express();
	app.set("views", fileURLToPath(new URL("../views/", import.meta.url)));
	app.get("/", home);
	app.get("/api/status", combinedStatus);
	app.get("/api/bus/status", busStatus);
	app.get("/api/rr/status", trainStatus);
	app.get("/api/bus/raw_data", busRaw);
	app.get("/api/rr/raw_data", trainRaw);
	app.get("/debug", debug);
	const server = app.listen(0, "127.0.0.1");
	t.after(() => new Promise((resolve, reject) => {
		server.close((error) => error ? reject(error) : resolve());
	}));
	await once(server, "listening");

	async function request(path) {
		const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
		assert.equal(response.status, 200);
		return response;
	}

	const startup = await (await request("/debug")).json();
	assert.equal(startup.bus.data.status.status, "(unknown)");
	assert.equal(startup.rr.data.status.status, undefined);
	assert.equal(startup.rr.data.time_t, -1);

	const time_t = Math.round(Date.now() / 1000);
	const rr = {
		num: 1, time: "train update", time_t, late_average: 12, raw_data: [{ trainno: "219" }],
		status: { status: "a little fucked", summary: "One train is late", late: ["Train 219 is late"] },
	};
	const bus = {
		num: 1, num_suspended: 1, time: "bus update", time_t, raw_data: [{ route_id: "42" }],
		status: { status: "a little fucked", summary: "One suspension", suspended: ["Bus route 42 is suspended"] },
	};
	set("rr", "data", rr);
	set("bus", "data", bus);

	const combined = await (await request("/api/status")).json();
	assert.deepEqual(combined.status.rr, { status: rr.status.status, summary: rr.status.summary });
	assert.deepEqual(combined.status.bus, { status: bus.status.status, summary: bus.status.summary });
	assert.equal(combined.time_t, undefined);
	assert.equal((await (await request("/api/rr/status")).json()).late_average, 12);
	assert.equal((await (await request("/api/bus/status")).json()).num_suspended, 1);
	assert.deepEqual((await (await request("/api/rr/raw_data")).json()).data, rr);
	assert.deepEqual((await (await request("/api/bus/raw_data")).json()).data, bus);
	assert.deepEqual(await (await request("/debug")).json(), { rr: { data: rr }, bus: { data: bus } });

	const html = await (await request("/")).text();
	assert.match(html, /Train 219 is late/);
	assert.match(html, /Bus route 42 is suspended/);

	set("rr", "data", { ...rr, time_t: time_t - 601 });
	const staleHtml = await (await request("/")).text();
	assert.match(staleHtml, /\(unknown\)/);
	assert.doesNotMatch(staleHtml, /Train 219 is late/);
	assert.match(staleHtml, /Bus route 42 is suspended/);
});
