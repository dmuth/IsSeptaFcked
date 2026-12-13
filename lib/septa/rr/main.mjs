/**
* This module is used for interacting with SEPTA's API.
*
* @author Douglas Muth <http://www.dmuth.org/>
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
	getLateTrainNames as text_getLateTrainNames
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
	let data = data_get("rr", "raw_data");

	resolve(data);

	}));
}



/**
* This function returns trains which are late.
*
* @param array data Our list of trains to check
*
* @param integer min The minimum minutes a train must be late before we care
*
* @param integer max The maximum number of minutes a train must be late 
*	after which we DON'T care.  This is useful when checking to see if 
*	trains are only a few minutes late, for example.
*
* @return array An array of trains which are late.
*/
function getLate(data, min, max) {

	let retval = [];

	for (var k in data) {
		var row = data[k];
		var late = row["late"];

		if (late >= min && late <= max) {
			retval.push(row);
		}
	}

	return(retval);

} // End of getLate()


/**
* This function gets the average number of late minutes for all trains over 10 minutes late.
* I am aware that this number doesn't reflect all late trains.  If I did include them that
* would cause the average to skew towards numbers under 10, which isn't quite what I want here.
*
* @param object data Our various late trains.
*
* @return float The average number of minutes late.
*/
function getLateAverage(data) {

	let retval = 0;

	let num_trains = 0;
	let num_minutes_late = 0;

	for (var min in data) {

		var trains = data[min];

		for (const train in trains) {
			let late = trains[train]["late"];

			num_trains++;
			num_minutes_late += late;

		}
	}

	if (num_trains == 0) {
		retval = 0;
	} else {
		retval = num_minutes_late / num_trains;
	}

	//
	// Grab only the first decimal point in the average.
	//
	retval = parseInt(retval * 10) / 10;

	return(retval);

} // End of getLateAverage()


/**
* Logic to determine the over fuckedness of Regional Rail.
*
* @param array data Our associative array of late trains.
*
* @return string How fucked is Regional Rail?
*/
function getIsFucked(data) {

	var retval = "not fucked";

	if (data["10"].length >= 1) {
		retval = "a little fucked";
	} 

	if (data["30"].length >= 1) {
		retval = "fucked";
	}

	if (data["30"].length >= 5) {
		retval = "turbo fucked";
	}

	return(retval);

} // End of getIsFucked()


/**
* This function initializes our data array.
*/
function init(time, time_t) {

	var retval = {};
	retval["num"] = 0;
	retval["time"] = time;
	retval["time_t"] = time_t;
	retval["late"] = {};
	retval["status"] = {};
	let message = text_getMessage(retval)
	retval["status"]["message"] = message["message"];
	retval["status"]["summary"] = message["summary"];
	retval["status"]["css_class"] = text_getStatusClass(retval["status"]["status"]);

	return(retval);

} // End of init()


/**
* Actually process our raw data, determine how many trains 
* are late, levels of "fuckedness", etc.
*/
function processData(data) {
	return(new Promise( (resolve, reject) => {

	//
	// Pull out a copy of our raw data, then delete it
	//
	let _raw_data = data_get("rr", "raw_data");
	data_del("rr", "raw_data");

	//
	// Determine which trains are late past certain thresholds.
	//
	data["late"] = {};
	data["late"]["10"] = getLate(data["data"], 10, 29);
	data["late"]["30"] = getLate(data["data"], 30, 86400);

	//
	// Get average minutes late for any train over 10 minutes late.
	//
	data["late_average"] = getLateAverage(data["late"]);

	//
	// Now create human-readable statuses
	//
	if (process.env.SEPTA_RR_NO_DATA_FOUND !== undefined) {
		data["num"] = 0;
	}

	data["status"] = {};
	if (data["num"] >= 1) {
		data["status"]["status"] = getIsFucked(data["late"]);
		data["status"]["late"] = [];

		var late = text_getLateTrainNames(data["late"]["10"]);
		for (var k in late) {
			var row = late[k];
			data["status"]["late"].push(row);
		}

		var late = text_getLateTrainNames(data["late"]["30"]);
		for (var k in late) {
			var row = late[k];
			data["status"]["late"].push(row);
		}

	} else {
		data["status"]["status"] = "(no data found)";

	}
		
	data["status"]["css_class"] = text_getStatusClass(data["status"]["status"]);
	let message = text_getMessage(data);
	data["status"]["summary"] = message["summary"];
	data["status"]["message"] = message["message"];

	if (process.env.SEPTA_RR_DEBUG !== undefined) {
		console.log(JSON.stringify(data["status"], null, 4));
	}

	resolve(data);

	}));
} // End of processData()


export const { boot, getData } = createStatusRefresh({
	storeKey: "rr",
	initialStatus: init("never", -1),
	async loadStatus() {
		const data = await api.go();
		return processData(data);
	},
	markStale,
	timing: {
		get pollDelaySeconds() { return process.env.SEPTA_RR_API_SECS ?? 60; },
		get ageCheckIntervalSeconds() { return process.env.SEPTA_RR_API_AGE_CHECK_SECS ?? 300; },
		get displayStaleAfterSeconds() { return process.env.SEPTA_RR_TEXT_AGE_MAX_SECS ?? 600; },
		get earlyRefreshAfterSeconds() { return process.env.SEPTA_RR_API_AGE_MAX_SECS ?? 600; },
	},
});
