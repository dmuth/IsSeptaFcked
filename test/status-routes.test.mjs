import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express from "express";
import { archiveBusSnapshot, archiveRailSnapshot, initializeDatabase } from "../lib/septa/db.mjs";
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
	const directory = mkdtempSync(join(tmpdir(), "septa-routes-"));
	const db = initializeDatabase(join(directory, "septa.sqlite"));
	t.after(() => {
		db.close();
		rmSync(directory, { recursive: true, force: true });
	});
	const originalSfw = process.env.SEPTA_SITE_SFW;
	const originalRailDelay = process.env.SEPTA_RR_API_LATE;
	delete process.env.SEPTA_SITE_SFW;
	delete process.env.SEPTA_RR_API_LATE;
	t.after(() => {
		if (originalSfw === undefined) delete process.env.SEPTA_SITE_SFW;
		else process.env.SEPTA_SITE_SFW = originalSfw;
		if (originalRailDelay === undefined) delete process.env.SEPTA_RR_API_LATE;
		else process.env.SEPTA_RR_API_LATE = originalRailDelay;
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
	assert.deepEqual(await (await request("/api/bus/raw_data")).json(), { data: [], _removed: [] });
	for (const feed of ["bus", "rr"]) {
		assert.equal(startup[feed], null);
		const payload = await (await request(`/api/${feed}`)).json();
		assert.equal(payload._database_id, null);
		const { status, summary, message } = payload.status;
		assert.deepEqual({ status, summary, message }, {
			status: undefined, summary: undefined, message: undefined,
		});
	}
	const startupHtml = await (await request("/")).text();
	assert.equal((startupHtml.match(/\(unknown\)/g) ?? []).length, 2);
	assert.equal((startupHtml.match(/data last updated: never/g) ?? []).length, 2);

	const polledAt = Date.now();
	const rr = [{ trainno: "219", late: 12, SOURCE: "Airport", dest: "Center City" }];
	const bus = {
		data: [{ route_id: "bus_route_42", mode: "Bus", issuspended: "Y" }],
		_removed: ["advisory"],
	};
	archiveRailSnapshot(polledAt, []);
	archiveRailSnapshot(polledAt, rr);
	archiveRailSnapshot(polledAt - 1, []);
	archiveBusSnapshot(polledAt, bus);
	assert.equal((await (await request("/api/rr")).json())._database_id, 2);
	assert.equal((await (await request("/api/bus")).json())._database_id, 1);

	const combined = await (await request("/api/status")).json();
	assert.equal(combined.status.rr.status, "a little fucked");
	assert.equal(combined.status.bus.status, "a little fucked");
	assert.equal(combined.time_t, undefined);
	assert.equal((await (await request("/api/rr/status")).json()).late_average, 12);
	assert.equal((await (await request("/api/bus/status")).json()).num_suspended, 1);
	assert.deepEqual((await (await request("/api/rr/raw_data")).json()).data, rr);
	assert.deepEqual(await (await request("/api/bus/raw_data")).json(), {
		...bus, _comment: "Latest stored SEPTA route-status snapshot",
	});
	assert.deepEqual(await (await request("/debug")).json(), {
		rr: { id: 2, polled_at: polledAt, data: rr },
		bus: { id: 1, polled_at: polledAt, ...bus },
	});

	const html = await (await request("/")).text();
	assert.match(html, /Train #219: Airport to Center City is 12 minutes late/);
	assert.match(html, /Bus route 42 is currently suspended/);

	process.env.SEPTA_RR_API_LATE = "30";
	assert.equal((await (await request("/api/rr/status")).json()).late_average, 0);
	assert.deepEqual((await (await request("/api/rr/raw_data")).json()).data, rr);
	assert.equal(db.prepare("SELECT late FROM view_rr WHERE snapshot_id = 2").get().late, 12);
	delete process.env.SEPTA_RR_API_LATE;

	db.exec("UPDATE data_rr SET polled_at = polled_at - 601000");
	const stored = await (await request("/debug")).json();
	const before = await (await request("/api/status")).json();
	assert.deepEqual(before.status.rr, { status: "(unknown)", summary: combined.status.rr.summary });

	for (const [sfw, title] of [
		[false, "<title>Is SEPTA Fucked?</title>"],
		[true, "<title>Is SEPTA f*cked?</title>"],
	]) {
		if (sfw) process.env.SEPTA_SITE_SFW = "1";
		const staleHtml = await (await request("/")).text();
		assert.ok(staleHtml.includes(title));
		assert.match(staleHtml, /\(unknown\)/);
		assert.doesNotMatch(staleHtml, /Train #219/);
		assert.match(staleHtml, /Bus route 42 is currently suspended/);
	}
	assert.deepEqual(await (await request("/api/status")).json(), before);

	const fullTrain = await (await request("/api/rr")).json();
	assert.equal(fullTrain._database_id, 2);
	assert.equal(fullTrain._comment, "Regional Rail data processed by us");
	assert.equal(fullTrain.time_t, Math.round(polledAt / 1000) - 601);
	assert.equal(Object.hasOwn(fullTrain, "raw_data"), false);
	const fullBus = await (await request("/api/bus")).json();
	assert.equal(fullBus._comment, "Bus data processed by us");
	assert.equal(Object.hasOwn(fullBus, "raw_data"), false);
	assert.deepEqual(await (await request("/debug")).json(), stored);
});
