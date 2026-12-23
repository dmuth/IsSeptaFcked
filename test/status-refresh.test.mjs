import assert from "node:assert/strict";
import { test } from "node:test";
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
	let trainSnapshot;
	let busSnapshot;
	const train = createStatusRefresh({
		storeKey: "rr", clock, timing, initialStatus, markStale: markTrainStale,
		readLatest: () => trainSnapshot,
		toStatus: snapshot => snapshot.status,
		async poll() {
			trainLoads++;
			if (trainLoads === 1) await Promise.resolve();
			if (trainLoads === 2 || trainLoads === 3) throw new Error("SEPTA unavailable");
			const status = trainLoads === 1 ? trainStatus : recovered;
			trainSnapshot = { id: trainLoads === 1 ? 1 : 2, polled_at: status.time_t * 1000, status };
		},
	});
	const bus = createStatusRefresh({
		storeKey: "bus", clock, initialStatus, markStale: markBusStale,
		timing: { ...timing, pollDelaySeconds: 60, displayStaleAfterSeconds: 20, earlyRefreshAfterSeconds: 30 },
		readLatest: () => busSnapshot,
		toStatus: snapshot => snapshot.status,
		async poll() { busSnapshot = { id: 1, polled_at: 100_000, status: busStatus }; },
	});

	train.boot();
	bus.boot();
	assert.deepEqual(await train.getData(), { ...initialStatus, _database_id: null });
	assert.deepEqual(await train.getData(), { ...trainStatus, _database_id: 1 });
	assert.deepEqual(await bus.getData(), { ...busStatus, _database_id: 1 });

	t.mock.timers.tick(4_000);
	assert.deepEqual(await train.getData(), { ...trainStatus, _database_id: 1 });
	assert.equal(trainLoads, 2);
	t.mock.timers.tick(2_000);
	assert.deepEqual(await train.getData(), { ...trainStatus, _database_id: 1 });

	t.mock.timers.tick(1_000);
	const stale = await train.getData();
	assert.equal(stale._database_id, 1);
	assert.equal(trainLoads, 2);
	assert.equal(stale.status.status, "(unknown)");
	assert.deepEqual(stale.status.late, []);
	assert.equal(stale.status.summary, trainStatus.status.summary);
	assert.deepEqual(stale.raw_data, trainStatus.raw_data);
	assert.deepEqual(trainStatus.status.late, ["219"]);
	assert.deepEqual(await bus.getData(), { ...busStatus, _database_id: 1 });

	t.mock.timers.tick(1_000);
	assert.equal(trainLoads, 3);
	assert.deepEqual(await train.getData(), stale);
	assert.equal(trainSnapshot.status, trainStatus);

	t.mock.timers.tick(2_000);
	await Promise.resolve();
	assert.deepEqual(await train.getData(), { ...recovered, _database_id: 2 });
	t.mock.timers.tick(2_000);
	assert.equal(trainLoads, 4);
	assert.equal(log.mock.callCount(), 2);
});

test("stop drains an active poll and cancels both kinds of scheduled work", async (t) => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const { promise, resolve } = Promise.withResolvers();
	const poll = t.mock.fn(() => promise);
	const readLatest = t.mock.fn(() => undefined);
	const feed = createStatusRefresh({
		poll, readLatest,
		timing: { pollDelaySeconds: 4, ageCheckIntervalSeconds: 2 },
	});

	feed.boot();
	let stopped = false;
	const drain = feed.stop().then(() => { stopped = true; });
	t.mock.timers.tick(10_000);
	await Promise.resolve();
	assert.equal(stopped, false);
	assert.equal(readLatest.mock.callCount(), 0);

	resolve();
	await drain;
	t.mock.timers.tick(10_000);
	assert.equal(poll.mock.callCount(), 1);
	assert.equal(readLatest.mock.callCount(), 0);

	const idle = createStatusRefresh({
		poll, readLatest,
		timing: { pollDelaySeconds: 4, ageCheckIntervalSeconds: 2 },
	});
	idle.boot();
	await Promise.resolve();
	await idle.stop();
	t.mock.timers.tick(10_000);
	assert.equal(poll.mock.callCount(), 2);
	assert.equal(readLatest.mock.callCount(), 0);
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
