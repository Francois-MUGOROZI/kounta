// Saves what this version of the app leaves on a user's phone, as
// tests/fixtures/releases/v<version>.sql. Run `npm run db:capture` once per
// release that adds a migration, and never edit or delete the files: they stand
// for databases that real people have. See docs/adr/adr-001-backward-compatibility.md.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { openDatabase } from "./database";
import { dumpDatabase } from "./dump";
import { insertSampleData } from "./sampleData";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
// KOUNTA_ROOT points at a checkout of an older release (how the first files were made).
const sourceRoot = process.env.KOUNTA_ROOT ?? appRoot;
const { version } = JSON.parse(readFileSync(path.join(sourceRoot, "app.json"), "utf8")).expo;
const target = path.join(appRoot, "tests/fixtures/releases", `v${version}.sql`);
if (existsSync(target)) throw new Error(`v${version} is already captured. Released databases never change.`);

const { initDatabase } = await import(pathToFileURL(path.join(sourceRoot, "database.ts")).href);
const db = openDatabase();
await initDatabase(db);
await insertSampleData(db);
// Seed timestamps are the only thing that differs between runs.
await db.runAsync("UPDATE categories SET created_at = '2026-01-01T00:00:00.000Z' WHERE id < 100");
writeFileSync(target, await dumpDatabase(db));
console.log(`Captured ${path.relative(appRoot, target)}`);
