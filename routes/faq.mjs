/**
* This module handles rendering of our front page.
*
* @author Douglas Muth <http://www.dmuth.org/>
*
*/

import { isProductionEnv } from "../lib/util.mjs";

import { faqHtml } from "../lib/markdown.mjs";

import {
	is_sfw as sfw_is_sfw, 
	filter as sfw_filter
} from "../lib/sfw.mjs";

export function go(request, response) {

	let is_sfw = sfw_is_sfw(request);

	let title_home = "Is SEPTA Fucked?";
	let title = "FAQ - " + title_home;
	if (is_sfw) {
		title = sfw_filter(title);
	}

	response.render("layout.ejs", {
		"page": "content",
		"section": "faq",
		"contentHtml": faqHtml,
		"title_home": title_home,
		"title": title,
		"production": isProductionEnv(),
		"is_sfw": is_sfw,
		"uri": request["url"],
		});

} // End of go()


