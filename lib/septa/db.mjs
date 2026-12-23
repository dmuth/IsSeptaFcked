import { DatabaseSync } from "node:sqlite";

let insertRail;
let insertBus;
let latestRail;
let latestBus;

export function initializeDatabase(path = process.env.SEPTA_DB_PATH) {
	if (!path?.trim() || path === ":memory:") {
		throw new Error("SEPTA_DB_PATH must name an on-disk SQLite database");
	}

	const db = new DatabaseSync(path);
	try {
		if (db.prepare("PRAGMA journal_mode = WAL").get().journal_mode !== "wal") {
			throw new Error("SQLite did not enable WAL mode");
		}
		db.exec("PRAGMA synchronous = FULL");
		db.prepare("SELECT jsonb('[]')").get();
		db.exec(`
			BEGIN;
		`);
		if (db.prepare("PRAGMA user_version").get().user_version === 0) {
			db.exec("DROP VIEW IF EXISTS view_rr; DROP VIEW IF EXISTS view_bus;");
			for (const table of ["data_rr", "data_bus"]) {
				const legacy = db.prepare(`PRAGMA table_info(${table})`).all().some(column => column.name === "payload");
				if (legacy) {
					db.exec(`ALTER TABLE ${table} RENAME TO ${table}_legacy`);
				}
				db.exec(`
					CREATE TABLE IF NOT EXISTS ${table} (
						id INTEGER PRIMARY KEY,
						polled_at INTEGER NOT NULL,
						data BLOB NOT NULL
					) STRICT;
				`);
				if (legacy) {
					db.exec(`
						INSERT INTO ${table} (id, polled_at, data)
						SELECT id, CAST(round(unixepoch(polled_at, 'subsec') * 1000) AS INTEGER), payload
						FROM ${table}_legacy;
						DROP TABLE ${table}_legacy;
					`);
				}
				db.exec(`CREATE INDEX IF NOT EXISTS ${table}_latest ON ${table} (polled_at DESC, id DESC)`);
			}
			db.exec("PRAGMA user_version = 1");
		}
		db.exec(`
			CREATE VIEW IF NOT EXISTS view_rr AS
				SELECT snapshot.id AS snapshot_id,
					strftime('%Y-%m-%dT%H:%M:%fZ', snapshot.polled_at / 1000.0, 'unixepoch') AS polled_at,
					item.value ->> '$.trainno' AS trainno,
					CASE WHEN json_type(item.value, '$.late') = 'integer'
						THEN NULLIF(item.value ->> '$.late', 999)
					END AS late,
					item.value ->> '$.line' AS line,
					item.value ->> '$.nextstop' AS nextstop
				FROM data_rr AS snapshot, json_each(snapshot.data) AS item;
			DROP VIEW IF EXISTS view_bus;
			CREATE VIEW view_bus AS
				SELECT snapshot.id AS snapshot_id,
					strftime('%Y-%m-%dT%H:%M:%fZ', snapshot.polled_at / 1000.0, 'unixepoch') AS polled_at,
					item.value ->> '$.route' AS route,
					item.value ->> '$.route_id' AS route_id,
					item.value ->> '$.route_name' AS route_name,
					item.value ->> '$.mode' AS mode,
					item.value ->> '$.issuppend' AS issuppend,
					item.value ->> '$.issuspended' AS issuspended
				FROM data_bus AS snapshot, json_each(snapshot.data, '$.data') AS item
				WHERE item.value ->> '$.mode' = 'Bus';
			COMMIT;
		`);
		insertRail = db.prepare("INSERT INTO data_rr (polled_at, data) VALUES (?, jsonb(?))");
		insertBus = db.prepare("INSERT INTO data_bus (polled_at, data) VALUES (?, jsonb(?))");
		latestRail = db.prepare("SELECT id, polled_at, json(data) AS data FROM data_rr ORDER BY polled_at DESC, id DESC LIMIT 1");
		latestBus = db.prepare("SELECT id, polled_at, json(data) AS data FROM data_bus ORDER BY polled_at DESC, id DESC LIMIT 1");
	} catch (error) {
		db.close();
		throw new Error(`Unable to initialize SEPTA SQLite database: ${error.message}`, { cause: error });
	}
	return db;
}

function archiveSnapshot(statement, feed, polledAt, payload) {
	try {
		statement.run(polledAt, JSON.stringify(payload));
	} catch (error) {
		console.error(`ERROR: Unable to archive ${feed} poll: ${error.message}`);
	}
}

export function archiveRailSnapshot(polledAt, payload) {
	archiveSnapshot(insertRail, "rail", polledAt, payload);
}

export function archiveBusSnapshot(polledAt, payload) {
	archiveSnapshot(insertBus, "bus", polledAt, payload);
}

function readSnapshot(statement) {
	const row = statement.get();
	return row ? { ...row, data: JSON.parse(row.data) } : null;
}

export function readLatestRailSnapshot() {
	return readSnapshot(latestRail);
}

export function readLatestBusSnapshot() {
	const snapshot = readSnapshot(latestBus);
	if (!snapshot) {
		return null;
	}
	const { id, polled_at, data: { data, _removed } } = snapshot;
	return { id, polled_at, data, _removed };
}
