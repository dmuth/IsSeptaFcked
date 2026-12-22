/**
* This module is actually responsible for fetching from SEPTA's Bus APi.
*
*/


import util from "util";
import xdate from "xdate";
import { fetchUrl } from "../../util.mjs";
import { archiveBusSnapshot } from "../db.mjs";

const archivedFields = new Set(["route", "route_id", "route_name", "mode", "issuppend", "issuspended"]);

/**
* Process our response and do some basic sanity checking.
*/
async function processData(url, time_t_start, status, body) {

	status = process.env.SEPTA_BUS_API_STATUS ?? status;

	//
	// Body not defined?  That's an error!
	//
	if (!body) {
		let error = util.format(
			"Body was null/undefined!  Status: %s", status);
		throw new Error("bus/api.js: processData(): " + error);
	}

	//
	// Non-200 status?  That's an error!
	//
	if (status != "200") {
		let error = util.format(
			"Status was %s, expecting 200!",
			status);
		throw new Error("bus/api.js: processData(): " + error);
	}

	let time_t = new Date().getTime() / 1000;
	let diff = time_t - time_t_start;
	diff = Math.round(diff * 1000) / 1000;
	let message = util.format("%d bytes read from %s in %d seconds",
		body.length, url, diff);
	console.log("bus/api.js: go(): " + message);

	body = process.env.SEPTA_BUS_API_BAD_JSON !== undefined ? "this will break JSON.parse" : body;

	try {
		var data = JSON.parse(body);

	} catch (e) {
		let error = util.format("Unable to parse JSON: '%s', Error: %s",
			body, util.inspect(e));
		throw new Error("bus/api.js: processData(): " + error);

	}

	return(data);

} // End of processData()


/**
* Our main entry point.  This fetches stats from SEPTA's Bus
* API and then transforms them into a format that we can actually 
* use elsewhere.
*/
export async function go() {

	let message = "bus/api.js: Fetching Bus data from API...";
	console.log(message);

	let url = "https://www3.septa.org/hackathon/Alerts/";
	let time_t_start = new Date().getTime() / 1000;
	let [status, body] = await fetchUrl(url);
	const polledAt = Date.now();
	let data = await processData(url, time_t_start, status, body);
	if (!Array.isArray(data) || data.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
		throw new Error("Expected a route-status feed array of objects");
	}
	if (process.env.SEPTA_BUS_API_UNKNOWN !== undefined) {
		throw new Error("Simulated unknown bus status");
	}
	const chance = process.env.SEPTA_RR_BUS_LATE_CHANCE;
	if (chance !== undefined) {
		for (const row of data) {
			if (row.mode === "Bus" && Math.floor(Math.random() * chance) === 0) {
				console.log(`DEBUG: Making bus ${row.route_id} suspended!`);
				row.issuspended = "Y";
			}
		}
	}
	const removed = new Set();
	const rows = data.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => {
		if (archivedFields.has(key)) {
			return true;
		}
		removed.add(key);
		return false;
	})));
	archiveBusSnapshot(polledAt, { data: rows, _removed: [...removed].sort() });

} // End of go()


/**
* Transform the data that we got from SEPTA into something I can 
* actually use.
*/
export function transformData(data, polledAt) {

	let retval = {};
	retval["data"] = {};
	retval["num"] = 0;
	retval["num_suspended"] = 0;
	retval["suspended"] = [];

	let count = 0;
	for (let k in data) {
		let row = data[k];

		let route_id = row["route_id"];
		let mode = row["mode"];

		//
		// We only want busses.
		//
		if (mode != "Bus") {
			continue;
		}
		
		const suspensionFlag = row["issuspended"] ?? row["issuppend"];
		const is_suspended = suspensionFlag === "Y" || suspensionFlag === "N" ? suspensionFlag : null;
		let row_out = {
			"route": route_id,
			"is_suspended": is_suspended,
			};
		retval["data"][route_id] = row_out;

		//
		// Note that as of this writing, I don't actually *know* what a 
		// "suspended" bus looks like in the API.  So I'm taking an 
		// educated guess here! I may need to revisit this in the future.
		//
		if (is_suspended == "Y") {
			retval["num_suspended"] += 1;
			retval["suspended"].push(route_id);
		}

		count++;

	}

	//
	// How many busses in total?
	//
	retval["num"] = count;

	//
	// Store a timestamp so we know when this data was fetched.
	//
	let date = new xdate(polledAt);
	retval["time"] = date.toString("ddd MMM dS, yyyy hh:mm:ss TT");
	retval["time_t"] = Math.round(date.getTime() / 1000);

	return(retval);

} // End of transformData()


export default { go };
