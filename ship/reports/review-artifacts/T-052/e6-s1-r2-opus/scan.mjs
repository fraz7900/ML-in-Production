// Runs the guard's own migration scan (its text is taken from map.test.ts at HEAD) over single statements, without a database.
import { readFileSync } from "node:fs";

const test = readFileSync(new URL("../../projects/yaarian/services/backend/src/safety/erase/map.test.ts", import.meta.url), "utf8");
const from = test.indexOf("  const identifier = String.raw");
const loop = test.indexOf("  for (const file of await migrationFiles(migrations))");
const strip = test.match(/\.replace\(\s*(\/\("\(.*\/g), \(_match/)[1];
const second = test.match(/\n\s+(\/\\bcreate\\s\+schema.*\/i),\n/)[1];
if (from < 0 || loop < from) throw new Error("the guard's text has changed");
const refuses = new Function("text", `${test.slice(from, loop)}
  const sql = text.replace(${strip}, (_m, quoted) => quoted ?? " ");
  return qualifiedRelation.test(sql) || ${second}.test(sql);`);

const cases = {
  "MUST BE REFUSED": [
    "CREATE TABLE archive.people (id text)", 'create table if not exists "Archive"."people" (id text)', "CREATE UNLOGGED TABLE\n archive\n.\n people (id text)",
    "CREATE TABLE /* here */ archive -- there\n .people (id text)", "CREATE SCHEMA archive", "CREATE SCHEMA IF NOT EXISTS archive AUTHORIZATION x",
    "SET search_path = archive", "SET LOCAL search_path TO archive", 'SET SESSION "search_path" TO archive', "SELECT set_config('search_path', 'archive', true)",
    "ALTER TABLE people SET SCHEMA archive", "ALTER TABLE IF EXISTS ONLY archive.people ADD COLUMN x text", "CREATE MATERIALIZED VIEW IF NOT EXISTS archive.m AS SELECT 1",
    "CREATE FOREIGN TABLE archive.f (t text) SERVER s", "CREATE TABLE public.people (id text)", "SELECT id, bio INTO archive.people FROM accounts",
    "SELECT id, bio INTO TABLE public.people FROM accounts", "DO $$ BEGIN EXECUTE 'CREATE TABLE archive.people (id text)'; END $$",
    "DO $$ BEGIN EXECUTE format('CREATE TABLE %I.people (id text)', 'archive'); END $$", "SELECT pg_catalog.set_config( 'search_path', 'archive', false)",
    "ALTER ROLE yaarian SET search_path = archive", "-- it's here\nCREATE TABLE archive.people (note text DEFAULT 'it''s')",
    "INSERT INTO t VALUES ('/*'); CREATE TABLE archive.people (id text); INSERT INTO t VALUES ('*/')",
  ],
  "SHOULD PASS": [
    "CREATE TABLE voice_notes (id text PRIMARY KEY, account_id text NOT NULL REFERENCES accounts(id))", "ALTER TABLE accounts ADD COLUMN used text NOT NULL DEFAULT 'no'",
    "CREATE INDEX i ON accounts (closed_at) WHERE erased_at IS NULL", "CREATE INDEX CONCURRENTLY IF NOT EXISTS i ON accounts (lower(accounts.handle))",
    "UPDATE reports SET call_kind = c.kind FROM calls c WHERE c.id = reports.call_id", "ALTER TABLE accounts ADD CONSTRAINT x CHECK (accounts.bio = '' AND accounts.closed_at IS NOT NULL) NOT VALID",
    "SET LOCAL lock_timeout = '2s'", "CREATE TEMP TABLE todo AS SELECT a.id FROM accounts a", "-- never create schema archive here\nSELECT 1",
    "/* ALTER TABLE x SET SCHEMA y */ SELECT 1", "ALTER TABLE accounts ALTER COLUMN used SET STATISTICS 0", "CREATE VIEW v AS SELECT a.id FROM accounts a",
    "CREATE EXTENSION IF NOT EXISTS btree_gist SCHEMA public", "UPDATE accounts SET schema_version = 2",
    "CREATE FUNCTION f() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$ BEGIN RETURN NEW; END; $$",
    "CREATE FUNCTION f() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$ BEGIN RETURN NEW; END; $$",
    "COMMENT ON TABLE accounts IS 'Never create schema archive'", "ALTER SEQUENCE staff_log_n OWNED BY staff_log.n", "CREATE SEQUENCE staff_log_n OWNED BY staff_log.n",
  ],
};
for (const [title, statements] of Object.entries(cases)) {
  console.log(title);
  for (const text of statements) {
    const refused = refuses(text);
    console.log(`  ${refused === (title === "MUST BE REFUSED") ? "ok " : "NOT"} ${refused ? "refused" : "passed "} ${text.replaceAll("\n", "\\n").slice(0, 150)}`);
  }
}
