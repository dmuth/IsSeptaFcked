/**
* This module is used for interacting with the SEPTA Bus API.
*/


import { get as data_get } from "../../data.mjs";
import { createStatusRefresh } from "../status-refresh.mjs";
import { del as data_del } from "../../data.mjs";


//
// Our module that actually fetches and transforms the data from the API.
//
import api from "./api.mjs";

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
	return(new Promise( (resolve, reject) => {
	//
	// Make a copy of this data first, since we don't want an outside 
	// caller to modify data that's returned by reference.
	//
	let data = data_get("bus", "raw_data");
	resolve(data);

	}));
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
	retval["status"]["status"] = "(unknown)";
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
	// Pull out a copy of our raw data, then delete it
	//
	let _raw_data = data_get("bus", "raw_data");
	data_del("bus", "raw_data");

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


export const { boot, getData } = createStatusRefresh({
	storeKey: "bus",
	initialStatus: init("never", -1),
	async loadStatus() {
		let data = await api.go();
		if (process.env.SEPTA_BUS_API_UNKNOWN !== undefined) {
			data = null;
		}
		return processData(data);
	},
	markStale,
	timing: {
		get pollDelaySeconds() { return process.env.SEPTA_BUS_API_SECS ?? 300; },
		get ageCheckIntervalSeconds() { return process.env.SEPTA_BUS_API_AGE_CHECK_SECS ?? 600; },
		get displayStaleAfterSeconds() { return process.env.SEPTA_BUS_TEXT_AGE_MAX_SECS ?? 600; },
		get earlyRefreshAfterSeconds() { return process.env.SEPTA_BUS_API_AGE_MAX_SECS ?? 1200; },
	},
});
