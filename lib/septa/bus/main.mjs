/**
* This module is used for interacting with the SEPTA Bus API.
*/


import { createStatusRefresh } from "../status-refresh.mjs";
import { readLatestBusSnapshot } from "../db.mjs";


//
// Our module that actually fetches and transforms the data from the API.
//
import { go as poll, transformData } from "./api.mjs";

//
// Our module to convert our data to text
//
import { 
	getStatusClass as text_getStatusClass,
	getMessage as text_getMessage,
	markStale,
	getSuspendedNames as text_getSuspendedNames
} from "./text.mjs";


/**
* Return our raw data. This will probably be used for debugging.
*/
export function getRawData() {
	const snapshot = readLatestBusSnapshot();
	if (!snapshot) {
		return null;
	}
	const { data, _removed } = snapshot;
	return { data, _removed };
}



/**
* Logic to determine the overall fuckedness of busses.
*
* @param integer num_suspended How many busses are suspended?
*
* @return string How fucked is the SEPTA bus system?
*/
function getIsFucked(num_suspended) {

	var retval = "not fucked";

	if (num_suspended >= 1 && num_suspended <= 5) {
		retval = "a little fucked";

	} else if (num_suspended > 5 && num_suspended <= 20) {
		retval = "fucked";

	} else if (num_suspended > 20) {
		//
		// In honor of COVID-19
		//
		retval = "fuuuuuuuucked";

	}

	return(retval);

} // End of getIsFucked()


/**
* This function initializes our data array.
*/
function init(time, time_t) {

	let retval = {};
	retval["num"] = 0;
	retval["time"] = time;
	retval["time_t"] = time_t;
	retval["late"] = {};
	retval["status"] = {};
	let message = text_getMessage(retval);
	retval["status"]["message"] = message["message"];
	retval["status"]["summary"] = message["summary"];
	retval["status"]["css_class"] = text_getStatusClass(retval["status"]["status"]);

	return(retval);

} // End of init()


/**
* Actually process our raw data, determine how many buses
* are suspended, levels of "fuckedness", etc.
*/
function processData(data) {
	return(new Promise( (resolve, reject) => {

	//
	// Now create human-readable statuses
	//
	if (process.env.SEPTA_BUS_NO_DATA_FOUND !== undefined) {
		data["num"] = 0;
	}

	data["status"] = {};

	if (data["num"] >= 1) {
		data["status"]["status"] = getIsFucked(data["num_suspended"]);
		data["status"]["suspended"] = text_getSuspendedNames(data["suspended"]);

	} else {
		data["status"]["status"] = "(no data found)";

	}
		
	data["status"]["css_class"] = text_getStatusClass(data["status"]["status"]);
	let message = text_getMessage(data);
	data["status"]["summary"] = message["summary"];
	data["status"]["message"] = message["message"];

	if (process.env.SEPTA_BUS_DEBUG !== undefined) {
		console.log(JSON.stringify(data["status"], null, 4));
	}

	resolve(data);

	}));
} // End of processData()


export const { boot, getData, stop } = createStatusRefresh({
	storeKey: "bus",
	initialStatus: init("never", -1),
	readLatest: readLatestBusSnapshot,
	poll,
	toStatus(snapshot) {
		return processData(transformData(snapshot.data, snapshot.polled_at));
	},
	markStale,
	timing: {
		get pollDelaySeconds() { return process.env.SEPTA_BUS_API_SECS ?? 300; },
		get ageCheckIntervalSeconds() { return process.env.SEPTA_BUS_API_AGE_CHECK_SECS ?? 600; },
		get displayStaleAfterSeconds() { return process.env.SEPTA_BUS_TEXT_AGE_MAX_SECS ?? 600; },
		get earlyRefreshAfterSeconds() { return process.env.SEPTA_BUS_API_AGE_MAX_SECS ?? 1200; },
	},
});
