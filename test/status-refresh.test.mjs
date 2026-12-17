import assert from "node:assert/strict";
import { test } from "node:test";
import { get } from "../lib/data.mjs";
import { createStatusRefresh } from "../lib/septa/status-refresh.mjs";
import { markStale as markBusStale } from "../lib/septa/bus/text.mjs";
import { markStale as markTrainStale } from "../lib/septa/rr/text.mjs";

test("refresh retains status on failure, ages it independently, and can poll early", async (t) => {
	t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 100_000 });
	const log = t.mock.method(console, "log", () => {});
	const clock = {
		now: () => Date.now(),
		setTimeout: (...args) => setTimeout(...args),
		clearTimeout: (timer) => clearTimeout(timer),
	};
	const timing = {
		pollDelaySeconds: 4,
		ageCheckIntervalSeconds: 2,
		displayStaleAfterSeconds: 6,
		earlyRefreshAfterSeconds: 8,
	};
	const initialStatus = { time: "never", time_t: -1 };
	const trainStatus = {
		time_t: 100,
		raw_data: [{ trainno: "219" }],
		status: { status: "a little fucked", late: ["219"], summary: "One train is late" },
	};
	const busStatus = {
		time_t: 100,
		status: { status: "fucked", suspended: ["42"], summary: "One bus route is suspended" },
	};
	const recovered = { ...trainStatus, time_t: 110 };
	let trainLoads = 0;
	const train = createStatusRefresh({
		storeKey: "rr", clock, timing, initialStatus, markStale: markTrainStale,
		async loadStatus() {
			trainLoads++;
			if (trainLoads === 1) return trainStatus;
			if (trainLoads < 4) throw new Error("SEPTA unavailable");
			return recovered;
		},
	});
	const bus = createStatusRefresh({
		storeKey: "bus", clock, initialStatus, markStale: markBusStale,
		timing: { ...timing, pollDelaySeconds: 60, displayStaleAfterSeconds: 20, earlyRefreshAfterSeconds: 30 },
		loadStatus: async () => busStatus,
	});

	train.boot();
	bus.boot();
	assert.equal(await train.getData(), initialStatus);
	assert.equal(await train.getData(), trainStatus);
	assert.equal(await bus.getData(), busStatus);

	t.mock.timers.tick(4_000);
	assert.equal(await train.getData(), trainStatus);
	assert.equal(trainLoads, 2);
	t.mock.timers.tick(2_000);
	assert.equal(await train.getData(), trainStatus);

	t.mock.timers.tick(1_000);
	const stale = await train.getData();
	assert.equal(trainLoads, 2);
	assert.equal(stale.status.status, "(unknown)");
	assert.deepEqual(stale.status.late, []);
	assert.equal(stale.status.summary, trainStatus.status.summary);
	assert.deepEqual(stale.raw_data, trainStatus.raw_data);
	assert.deepEqual(trainStatus.status.late, ["219"]);
	assert.equal(await bus.getData(), busStatus);

	t.mock.timers.tick(1_000);
	assert.equal(trainLoads, 3);
	assert.deepEqual(await train.getData(), stale);
	assert.equal(get("rr", "data"), trainStatus);

	t.mock.timers.tick(2_000);
	await Promise.resolve();
	assert.equal(await train.getData(), recovered);
	t.mock.timers.tick(2_000);
	assert.equal(trainLoads, 4);
	assert.equal(log.mock.callCount(), 2);
});

test("marking bus status stale clears suspensions without changing the last observation", () => {
	const current = {
		time_t: 100,
		status: { status: "fucked", suspended: ["42"], summary: "One bus route is suspended" },
	};
	const stale = markBusStale(current, 600);
	assert.equal(stale.time_t, 100);
	assert.equal(stale.status.status, "(unknown)");
	assert.match(stale.status.message, /over 10 minutes old/);
	assert.equal(stale.status.summary, current.status.summary);
	assert.deepEqual(stale.status.suspended, []);
	assert.deepEqual(current.status.suspended, ["42"]);
});
