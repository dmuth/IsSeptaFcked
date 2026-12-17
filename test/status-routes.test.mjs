import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";
import { set } from "../lib/data.mjs";
import { go as home } from "../routes/main.mjs";
import { go as combinedStatus } from "../routes/api-status.mjs";
import { go as busFull } from "../routes/api-bus.mjs";
import { go as trainFull } from "../routes/api-rr.mjs";
import { go as busStatus } from "../routes/api-bus-status.mjs";
import { go as trainStatus } from "../routes/api-rr-status.mjs";
import { go as busRaw } from "../routes/api-bus-raw.mjs";
import { go as trainRaw } from "../routes/api-rr-raw.mjs";
import { go as debug } from "../routes/debug.mjs";

test("existing routes read startup and published train and bus status", async (t) => {
	const originalSfw = process.env.SEPTA_SITE_SFW;
	delete process.env.SEPTA_SITE_SFW;
	t.after(() => {
		if (originalSfw === undefined) delete process.env.SEPTA_SITE_SFW;
		else process.env.SEPTA_SITE_SFW = originalSfw;
	});
	const app = express();
	app.set("views", fileURLToPath(new URL("../views/", import.meta.url)));
	app.get("/", home);
	app.get("/api/status", combinedStatus);
	app.get("/api/bus", busFull);
	app.get("/api/rr", trainFull);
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
	for (const feed of ["bus", "rr"]) {
		assert.equal(startup[feed].data.time_t, -1);
		const { status, summary, message } = (await (await request(`/api/${feed}`)).json()).status;
		assert.deepEqual({ status, summary, message }, {
			status: undefined, summary: undefined, message: undefined,
		});
	}
	const startupHtml = await (await request("/")).text();
	assert.equal((startupHtml.match(/\(unknown\)/g) ?? []).length, 2);
	assert.equal((startupHtml.match(/data last updated: never/g) ?? []).length, 2);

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

	const oldTrain = { ...rr, time_t: time_t - 601 };
	const stored = { rr: { data: structuredClone(oldTrain) }, bus: { data: structuredClone(bus) } };
	set("rr", "data", oldTrain);
	const before = await (await request("/api/status")).json();
	assert.deepEqual(before.status.rr, { status: "(unknown)", summary: rr.status.summary });

	for (const [sfw, title] of [
		[false, "<title>Is SEPTA Fucked?</title>"],
		[true, "<title>Is SEPTA f*cked?</title>"],
	]) {
		if (sfw) process.env.SEPTA_SITE_SFW = "1";
		const staleHtml = await (await request("/")).text();
		assert.ok(staleHtml.includes(title));
		assert.match(staleHtml, /\(unknown\)/);
		assert.doesNotMatch(staleHtml, /Train 219 is late/);
		assert.match(staleHtml, /Bus route 42 is suspended/);
	}
	assert.deepEqual(await (await request("/api/status")).json(), before);

	const fullTrain = await (await request("/api/rr")).json();
	assert.equal(fullTrain._comment, "Regional Rail data processed by us");
	assert.equal(fullTrain.time_t, oldTrain.time_t);
	assert.deepEqual(fullTrain.raw_data, rr.raw_data);
	assert.equal((await (await request("/api/bus")).json())._comment, "Bus data processed by us");
	assert.deepEqual(await (await request("/debug")).json(), stored);
});
