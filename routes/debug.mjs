/**
* This module is our handler for echo functionality.
*
* @author Douglas Muth <http://www.dmuth.org/>
*/

import { readLatestBusSnapshot, readLatestRailSnapshot } from "../lib/septa/db.mjs";

/**
* This function is our main entry point.
*/
export function go(request, response) {

	const retval = { rr: readLatestRailSnapshot(), bus: readLatestBusSnapshot() };

	response.header("Content-Type", "application/json");
	response.send(JSON.stringify(retval, null, 2));

} // End of go()
