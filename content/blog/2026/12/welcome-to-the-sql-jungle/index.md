---
title: Welcome to the SQL Jungle
date: "2026-12-22T06:07:00-05:00"
author: "[Douglas Muth](https://www.dmuth.org/contact)"
---

With [version 0.6.24](/version), I've made some exciting changes under the hood.

First and foremost, Regional Rail and bus data is now being persisted in a SQLite database!  Previously, data was just stored in a Node.js varaible which was overwritten when new data was downloaded.  This change means that historical train and bus data is now persisted for future use, and I do have some ideas for what I can do with it.

"But Docker instances are ephemeral, how are you retaining the data between deployments?", I hear you ask!  Well the nice thing about SQLite is that it's just a file on disk, and files on disk can be... copied to places like AWS S3!  So I have a background process in the container that performs a backup to S3 every 30 seconds.  On container startup, the latest backup is downloaded and the webserver started--this lets us pick up where we left off.

I made some other tweaks to the fields that [the API](/api) returns and suppresses, and changed `number` to `trainno` so it is at least consistent with SEPTA's API.

Finally, I discovered that trying to use the AWS CLI utility in a container is kinda sorta _cursed_, in that the CLI by default attempts to query EC2 metadata endpoints.  On my iMac, there's no issue, but in Docker those endpoints time out, which increases time to do backups and restores by a few seconds and we can't have _that_, now can we?  Turns out that prepending `AWS_EC2_METADATA_DISABLED=true` to any AWS CLI command skips that check and speeds up the backup and restore operations considerably.

I got more updates, which are likely to happen after Christmas, and I'll update the blog when that happens!
