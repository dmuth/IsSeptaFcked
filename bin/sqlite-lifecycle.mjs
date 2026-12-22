import { createReadStream, createWriteStream, rmSync } from "node:fs";
import { lstat, mkdtemp, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { backup, DatabaseSync } from "node:sqlite";
import { createGunzip, createGzip } from "node:zlib";

async function createBackup(source, snapshot, archive) {
	const db = new DatabaseSync(source, { readOnly: true });
	const deadline = setTimeout(() => {
		console.error("SQLite snapshot exceeded the 60-second deadline.");
		try {
			rmSync(dirname(snapshot), { recursive: true, force: true });
		} finally {
			process.exit(1);
		}
	}, 60_000);
	try {
		await backup(db, snapshot);
	} finally {
		clearTimeout(deadline);
		db.close();
	}
	await pipeline(createReadStream(snapshot), createGzip(), createWriteStream(archive, { mode: 0o600 }));
}

async function restoreBackup(archive, snapshot, destination) {
	await pipeline(createReadStream(archive), createGunzip(), createWriteStream(snapshot, { mode: 0o600 }));
	// SQLite accepts an empty file as a new database. Require an actual database image.
	if ((await lstat(snapshot)).size === 0) {
		throw new Error("Backup contains an empty database file");
	}
	const db = new DatabaseSync(snapshot, { readOnly: true });
	try {
		const results = db.prepare("PRAGMA integrity_check").all();
		if (results.length !== 1 || results[0].integrity_check !== "ok") {
			throw new Error("Backup failed SQLite integrity_check");
		}
	} finally {
		db.close();
	}
	for (const suffix of ["-wal", "-shm", "-journal"]) {
		const sidecar = destination + suffix;
		const exists = await lstat(sidecar).then(() => true, error => {
			if (error.code === "ENOENT") return false;
			throw error;
		});
		if (exists) throw new Error(`Restore refused: SQLite sidecar exists at ${sidecar}`);
	}
	await rename(snapshot, destination);
}

const [command, source, destination] = process.argv.slice(2);
if (!["backup", "restore"].includes(command) || !source || !destination) {
	throw new Error("Usage: sqlite-lifecycle.mjs {backup|restore} SOURCE DESTINATION");
}
const staging = await mkdtemp(join(dirname(destination), ".sqlite-stage-"));
try {
	const snapshot = join(staging, "snapshot.sqlite");
	if (command === "backup") {
		const archive = join(staging, "snapshot.gz");
		await createBackup(source, snapshot, archive);
		await rename(archive, destination);
	} else {
		await restoreBackup(source, snapshot, destination);
	}
} finally {
	await rm(staging, { recursive: true, force: true });
}
