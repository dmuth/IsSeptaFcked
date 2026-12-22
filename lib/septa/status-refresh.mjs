const systemClock = { now: Date.now, setTimeout, clearTimeout };

/**
 * Manage publication and refresh for one feed. Timing values are in seconds;
 * callers can use getters to read overrides when the timing is needed.
 */
export function createStatusRefresh({
	storeKey, initialStatus, readLatest, toStatus, poll, markStale, timing, clock = systemClock,
}) {
	let refreshTimer;
	let ageCheckTimer;
	let activeRefresh;
	let polling = false;
	let stopped = false;

	async function getData() {
		const snapshot = readLatest();
		if (!snapshot) {
			return { ...initialStatus, _database_id: null };
		}
		const observation = await toStatus(snapshot);
		const age = Math.round(clock.now() / 1000) - observation.time_t;
		const staleAge = timing.displayStaleAfterSeconds;
		if (observation.time_t != -1 && age > staleAge) {
			return { ...markStale(observation, staleAge), _database_id: snapshot.id };
		}
		return { ...observation, _database_id: snapshot.id };
	}

	async function refresh() {
		polling = true;
		try {
			await poll();
		} catch (error) {
			console.log(`ERROR: ${storeKey} status refresh: ${error.stack}`);
		} finally {
			polling = false;
			if (!stopped) {
				refreshTimer = clock.setTimeout(startRefresh, timing.pollDelaySeconds * 1000);
			}
		}
	}

	function startRefresh() {
		activeRefresh = refresh();
	}

	function scheduleAgeCheck() {
		const checkInterval = timing.ageCheckIntervalSeconds;
		const earlyRefreshAge = timing.earlyRefreshAfterSeconds;

		ageCheckTimer = clock.setTimeout(() => {
			try {
				const snapshot = readLatest();
				const observedAt = snapshot ? Math.round(snapshot.polled_at / 1000) : -1;
				const age = Math.round(clock.now() / 1000) - observedAt;
				if (!polling && age > earlyRefreshAge) {
					clock.clearTimeout(refreshTimer);
					startRefresh();
				}
			} catch (error) {
				console.log(`ERROR: ${storeKey} status age check: ${error}`);
			} finally {
				if (!stopped) scheduleAgeCheck();
			}
		}, checkInterval * 1000);
	}

	function boot() {
		startRefresh();
		scheduleAgeCheck();
	}

	async function stop() {
		stopped = true;
		clock.clearTimeout(refreshTimer);
		clock.clearTimeout(ageCheckTimer);
		await activeRefresh;
	}

	return { boot, getData, stop };
}
