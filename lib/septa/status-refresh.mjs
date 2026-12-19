import { get, set } from "../data.mjs";

const systemClock = { now: Date.now, setTimeout, clearTimeout };

/**
 * Manage publication and refresh for one feed. Timing values are in seconds;
 * callers can use getters to read overrides when the timing is needed.
 */
export function createStatusRefresh({
	storeKey, initialStatus, loadStatus, markStale, timing, clock = systemClock,
}) {
	let refreshTimer;
	set(storeKey, "data", initialStatus);

	async function getData() {
		const observation = get(storeKey, "data");
		const age = Math.round(clock.now() / 1000) - observation.time_t;
		const staleAge = timing.displayStaleAfterSeconds;
		if (observation.time_t != -1 && age > staleAge) {
			return markStale(observation, staleAge);
		}
		return observation;
	}

	async function refresh() {
		try {
			const status = await loadStatus();
			set(storeKey, "data", status);
		} catch (error) {
			console.log(`ERROR: ${storeKey} status refresh: ${error.stack}`);
		} finally {
			refreshTimer = clock.setTimeout(refresh, timing.pollDelaySeconds * 1000);
		}
	}

	function scheduleAgeCheck() {
		const checkInterval = timing.ageCheckIntervalSeconds;
		const earlyRefreshAge = timing.earlyRefreshAfterSeconds;

		clock.setTimeout(() => {
			try {
				const status = get(storeKey, "data");
				const age = Math.round(clock.now() / 1000) - status.time_t;
				if (age > earlyRefreshAge) {
					// This only cancels a scheduled refresh; a load may still be in flight.
					clock.clearTimeout(refreshTimer);
					refresh();
				}
			} catch (error) {
				console.log(`ERROR: ${storeKey} status age check: ${error}`);
			} finally {
				scheduleAgeCheck();
			}
		}, checkInterval * 1000);
	}

	function boot() {
		refresh();
		scheduleAgeCheck();
	}

	return { boot, getData };
}
