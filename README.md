
# What is this?

This is the code repository for the [IsSEPTAFcked.com]("http://www.isSeptaFcked.com/)
Or, if you are a regular commuter on SEPTA: [IsSEPTAFucked.com](https://www.isSeptaFucked.com/)

Screenshot:
<img src="https://raw.githubusercontent.com/dmuth/IsSeptaFcked/master/img/septa.png" alt="Screenshot" />

## Why the profanity?

This, and many more questions are answered in the FAQ: http://www.isseptafucked.com/faq

## How does it work?

Once every minute, it makes an API request for SEPTA's Regional Rail trains.  
It then esitmates "fuckedness" as follows:

- All trains < 10 minutes late: Not Fucked
- 1 or more trains >= 10 minutes late and < 30 minutes late: A Little Fucked
- 1 or more trains >= 30 minutes late: Fucked

If you have any questions, feel free to reach out to me. I can be reached
here on GitHub or through the many social networks I am on: [http://www.dmuth.org/contact](http://www.dmuth.org/contact)

## Media Coverage

- [New Web App Tells You When SEPTA Is F#$%ed](http://www.phillymag.com/news/2012/09/26/web-app-tells-septa-f%ED/)
- [Now more timely than ever: Is SEPTA F*cked](http://technical.ly/philly/2016/07/06/is-septa-fucked-douglas-muth/)
- [That snow storm sent SEPTA trains to new ‘Turbo F*cked’ status](https://technical.ly/philly/2018/11/16/septa-regional-rail-turbo-fcked/)
- [The evolution of Doug Muth’s irreverent SEPTA delay tracker](https://technical.ly/philly/2019/09/29/evolution-doug-muth-irreverent-is-septa-fucked-delay-tracker/)

## Awards

Never thought I would win an award for profanity, Yet here we are.  IsSeptaFucked [won the "Best Side Prject" award](http://technical.ly/philly/2017/02/08/network-awards-winners/) in the NET/WORK Philly 2017 awards.  

## Architecture Overview

For fellow nerds out there, here's a brief rundown on how the various node.js modules are laid out:

- [`web.mjs`](web.mjs) - Express entry point; configures EJS and registers the routes.
- [`content/faq.md`](content/faq.md) and [`content/api.md`](content/api.md) - Editable Markdown for `/faq` and `/api`.
- [`lib/markdown.mjs`](lib/markdown.mjs) - Converts those files to HTML at startup with `markdown-it`, with raw HTML disabled. Restart the app to see Markdown edits.
- [`views/`](views/) - EJS templates:
  - [`layout.ejs`](views/layout.ejs) - Shared page shell and navigation. Includes the [footer](views/lib/footer.ejs) and, in production, [analytics](views/google_analytics.ejs).
  - [`index.ejs`](views/index.ejs) - Live dashboard at `/`; renders Regional Rail and bus status supplied by the route.
  - [`content.ejs`](views/content.ejs) - Shared template that displays the rendered Markdown for `/faq` and `/api`.
- `public/` - CSS and the site's robots.txt
- `node_modules/` - Modules installed with npm.
- `lib/logger.mjs` - Handles custom logging in Express.  Heroku uses proxies, and I would like to log the IP that incoming requests are forwarded for.
  - `lib/septa/rr/api.mjs` - Module that actually connects to SEPTA's Regional Rail API, and translates their data into something we can actually use.
  - `lib/septa/rr/main.mjs` - The main function in here is called at Express boot time, and it is responsible for calling SEPTA's API once a minute.  It is also responsible for determing the level of "fuckedness" of Regional Rail.
  - `lib/septa/rr/text.mjs` - Create messages based on the lateness data.
  - `lib/septa/bus/api.mjs` - Module that actually connects to SEPTA's bus API, and translates their data into something we can actually use.
  - `lib/septa/bus/main.mjs` - The main function in here is called at Express boot time, and it is responsible for calling SEPTA's bus API once every 5 minutes.  It is also responsible for determing the level of "fuckedness" of Regional Rail.
  - `lib/septa/bus/text.mjs` - Create messages based on the lateness data.
- `lib/sfw.mjs` - Makes the determination if we are running under the SFW domain, and does filtering of strings.
- `routes/` - Request handlers. `main.mjs`, `faq.mjs`, and `api.mjs` pass data to the shared EJS layout. The interactive API reference at `/api-docs` is served separately by Swagger UI using `swagger.json`.

## Development

The app requires Node.js 26 or newer and `SEPTA_DB_PATH` pointing to a
writable SQLite file. Set it in the process environment (see `env.sample`);
SQLite creates the file if its parent directory exists. Docker Compose
uses `/mnt/db.sqlite` in the project's bind mount. Fly uses a local file
that can be lost when the Machine is replaced.

`data_rr` and `data_bus` contain one JSONB snapshot per successful poll.
The `data` column contains the snapshot and `polled_at` stores Unix
milliseconds. The application reads the latest committed snapshot for each
feed, and the views display poll times in ISO 8601 UTC.
Query `view_rr` for train observations and `view_bus` for bus suspension
observations. The route-status archive keeps route identifiers, mode, and
suspension flags. Each bus snapshot's `_removed` array lists the sorted, unique
names of upstream fields discarded from at least one row across all modes.

### Locally

``` bash
# Install packages
npm install

# Set up our Env
cp env.sample env
vim env

#
# Optionally restore the database if you were working on it before
#
SEPTA_BACKUPS_S3_PREFIX=s3://dmuth-septa/prod ./bin/restore-db.sh 

./bin/app-run.sh
```

Now, go to [http://localhost:5000/](http://localhost:5000/)

#### Unit Testing

``` bash
node --test
```

### In Docker

``` bash
./bin/docker-build 
```
Now, go to [http://localhost:5000/](http://localhost:5000/)

### In bash in Docker

``` bash
./bin/docker-build bash

# Spin up the webserver on port 5000
cd /mnt && npm start
```

Now, go to [http://localhost:5000/](http://localhost:5000/)

## Testing

Testing can be done by setting these environment variables to force different kinds of behavior:

- Regional Rail:
  - `SEPTA_RR_API_STATUS` - Set the HTTP status code of the SEPTA Regional Rail API fetch
  - `SEPTA_RR_BAD_JSON` - Fake broken JSON from SEPTA Regional Rail API
  - `SEPTA_RR_API_LATE` - Starting at 0, increment each train's late time by this value.
  - `SEPTA_RR_API_SECS` - How often to fetch from SEPTA's Regional Rail API
  - `SEPTA_RR_API_AGE_CHECK_SECS` - How often to check the age of the RR data
  - `SEPTA_RR_API_AGE_MAX_SECS` - Max possible age of RR data.  If exceeded, SEPTA's API is called again.
  - `SEPTA_RR_TEXT_AGE_MAX_SECS` - Max possible age of RR data in the text display portion. If exceeded, the output changes.
  - `SEPTA_RR_NO_DATA_FOUND` - Set to return no RR train data
  - `SEPTA_RR_DEBUG` - Set to print debug info on the CLI
- Bus:
  - `SEPTA_BUS_API_STATUS` - Set the HTTP status code of the SEPTA Regional Rail API fetch
  - `SEPTA_BUS_BAD_JSON` - Fake broken JSON from SEPTA Regional Rail API
  - `SEPTA_BUS_API_UNKNOWN` - Make bus statuses be "unknown"
  - `SEPTA_BUS_API_LATE_CHANGE` - 1 in N chance of suspending a bus
  - `SEPTA_BUS_API_SECS` - How often to fetch from SEPTA's Bus API
  - `SEPTA_BUS_API_AGE_CHECK_SECS` - How often to check the age of the Bus data
  - `SEPTA_BUS_API_AGE_MAX_SECS` - Max possible age of Bus data.  If exceeded, SEPTA's API is called again.
  - `SEPTA_BUS_TEXT_AGE_MAX_SECS` - Max possible age of Bus data in the text display portion. If exceeded, the output changes.
  - `SEPTA_BUS_NO_DATA_FOUND` - Set to return no Bus data
  - `SEPTA_BUS_DEBUG` - Set to print debug info on the CLI
- Website:
  - `SEPTA_SITE_SFW` - Set for the SFW site

## Deployment in Fly.io

``` bash
# Deploy the app.  This will set the Git SHA1 and Build Time variables
./bin/fly-deploy

# Check the status of the app
flyctl status

# Watch the app log in real-time
flyctl logs

# Open the website in the browser
flyctl apps open

# List IPs
flyctl ips list
```

Additional troubleshhoting can be found at [https://fly.io/docs/getting-started/troubleshooting/](https://fly.io/docs/getting-started/troubleshooting/).
