import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { initializeDatabase } from "../lib/septa/db.mjs";
import { go as pollBus } from "../lib/septa/bus/api.mjs";
import { go as pollRail } from "../lib/septa/rr/api.mjs";
import { getData as getBusStatus } from "../lib/septa/bus/main.mjs";

test("successful polls persist JSONB snapshots and expose historical observations", async t => {
	const directory = mkdtempSync(join(tmpdir(), "septa-db-"));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	t.mock.method(console, "log", () => {});
	const logError = t.mock.method(console, "error", () => {});
	const originalEnv = process.env;
	t.after(() => { process.env = originalEnv; });
	process.env = { ...originalEnv, SEPTA_DB_PATH: "" };
	assert.throws(() => initializeDatabase(), /SEPTA_DB_PATH/);
	assert.throws(() => initializeDatabase(directory), /database/i);

	const path = join(directory, "septa.sqlite");
	const db = initializeDatabase(path);
	let response = new Response("[]");
	t.mock.method(globalThis, "fetch", async () => response);

	const trains = [
		{ trainno: "001", line: "Airport", nextstop: "Eastwick", late: 0, consist: "123" },
		{ trainno: "002", late: 999 },
		{ trainno: "003", late: "bad" },
		{ trainno: "004" },
	];
	for (const payload of [trains, trains, []]) {
		response = Response.json(payload);
		await pollRail();
	}
	response = Response.json({ error: "not an array" });
	await assert.rejects(pollRail(), /rail feed array/);

	const routes = [
		{ route: "1", route_id: "bus_route_1", route_name: "1", mode: "Bus", issuppend: "Y", issuspended: "N", detour: [], advisory: "text" },
		{ route_id: "bus_route_2", mode: "Bus", issuppend: "Y", issuspended: null, advisory: "" },
		{ route_id: "bus_route_3", mode: "Bus", issuppend: "Y", issuspended: "unknown" },
		{ route_id: "trolley_route_10", mode: "Trolley", issuspended: "Y", alert: null },
	];
	delete process.env.SEPTA_RR_BUS_LATE_CHANCE;
	response = Response.json(routes);
	await pollBus();
	const live = await getBusStatus();
	assert.deepEqual(live.suspended, ["bus_route_2"]);
	assert.equal(live.data.bus_route_3.is_suspended, null);

	process.env.SEPTA_RR_BUS_LATE_CHANCE = "1";
	response = Response.json(routes);
	await pollBus();
	const simulated = await getBusStatus();
	assert.equal(simulated.num_suspended, 3);
	db.exec("CREATE TRIGGER reject_bus BEFORE INSERT ON data_bus BEGIN SELECT RAISE(ABORT, 'write failed'); END");
	response = Response.json([]);
	await pollBus();
	assert.equal((await getBusStatus()).num_suspended, 3);
	assert.equal(logError.mock.callCount(), 1);
	db.close();

	const reopened = new DatabaseSync(path, { readOnly: true });
	try {
		const railSnapshots = reopened.prepare("SELECT id, polled_at, typeof(data) AS storage, json(data) AS data FROM data_rr ORDER BY id").all();
		assert.deepEqual(railSnapshots.map(row => row.id), [1, 2, 3]);
		assert.ok(railSnapshots.every(row => row.storage === "blob" && Number.isInteger(row.polled_at)));
		assert.deepEqual(railSnapshots.map(row => JSON.parse(row.data)), [trains, trains, []]);
		const rail = reopened.prepare("SELECT * FROM view_rr WHERE snapshot_id = 1 ORDER BY trainno").all();
		assert.deepEqual(rail.map(row => row.late), [0, null, null, null]);
		assert.equal(rail[0].nextstop, "Eastwick");
		assert.equal(rail[0].trainno, "001");
		assert.equal(rail[0].polled_at, new Date(railSnapshots[0].polled_at).toISOString());

		const bus = reopened.prepare("SELECT issuppend, issuspended FROM view_bus WHERE snapshot_id = ? ORDER BY route_id");
		assert.deepEqual(bus.all(1).map(row => [row.issuppend, row.issuspended]), [["Y", "N"], ["Y", null], ["Y", "unknown"]]);
		assert.deepEqual(bus.all(2).map(row => row.issuspended), ["Y", "Y", "Y"]);
		const snapshot = reopened.prepare("SELECT json(data) AS data FROM data_bus WHERE id = ?");
		const { data, _removed } = JSON.parse(snapshot.get(1).data);
		const [first, , , trolley] = data;
		assert.deepEqual(first, {
			route: "1", route_id: "bus_route_1", route_name: "1", mode: "Bus",
			issuppend: "Y", issuspended: "N",
		});
		assert.deepEqual(trolley, { route_id: "trolley_route_10", mode: "Trolley", issuspended: "Y" });
		assert.deepEqual(_removed, ["advisory", "alert", "detour"]);
		assert.equal(JSON.parse(snapshot.get(2).data).data[0].issuspended, "Y");

		assert.equal(reopened.prepare("SELECT count(*) AS count FROM data_bus").get().count, 2);
	} finally {
		reopened.close();
	}
});

test("existing JSONB snapshots migrate without changing IDs or poll instants", t => {
	const directory = mkdtempSync(join(tmpdir(), "septa-migration-"));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const path = join(directory, "septa.sqlite");
	const legacy = new DatabaseSync(path);
	const timestamp = "2026-12-21T15:04:05.123Z";
	const rows = [{ mode: "Bus", trainno: "001" }];
	const payloads = { rr: rows, bus: { data: rows, _removed: [] } };
	for (const [feed, payload] of Object.entries(payloads)) {
		const table = `data_${feed}`;
		legacy.exec(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY, polled_at TEXT NOT NULL, payload BLOB NOT NULL) STRICT`);
		legacy.prepare(`INSERT INTO ${table} VALUES (42, ?, jsonb(?))`).run(timestamp, JSON.stringify(payload));
	}
	legacy.exec("CREATE VIEW view_rr AS SELECT payload FROM data_rr; CREATE VIEW view_bus AS SELECT payload FROM data_bus");
	legacy.close();

	for (let startup = 0; startup < 2; startup++) {
		const db = initializeDatabase(path);
		try {
			for (const [feed, payload] of Object.entries(payloads)) {
				const row = db.prepare(`SELECT id, polled_at, json(data) AS data FROM data_${feed}`).get();
				assert.deepEqual([row.id, row.polled_at, JSON.parse(row.data)], [42, Date.parse(timestamp), payload]);
				assert.equal(db.prepare(`SELECT polled_at FROM view_${feed}`).get().polled_at, timestamp);
			}
		} finally {
			db.close();
		}
	}
});
