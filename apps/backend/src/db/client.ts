import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { config } from "../config.js";
import * as schema from "./schema.js";

const resolvedDbPath = path.resolve(process.cwd(), config.DATABASE_PATH);
fs.mkdirSync(path.dirname(resolvedDbPath), { recursive: true });

export const sqlite = new Database(resolvedDbPath);
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("foreign_keys = ON");

export const db = drizzle(sqlite, { schema });
export const databasePath = resolvedDbPath;
