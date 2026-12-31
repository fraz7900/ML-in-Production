// T-051 H6: every migration after 047 says in its first line whether the version in service before it runs with it
// (infra/server/yaarian.sh reads that line before it goes back). `yes` is a promise for every version since the last
// `no`, not only for the one before.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

import { afterEach, expect, it } from "vitest";

import { migrationFiles } from "./db.js";

const LAST_WITHOUT_LINE = 47;
// Exactly what yaarian.sh accepts: `yes`, or `no` with its reason or the README section.
const BACK_LINE = /^-- back: (yes|no: \S.*)$/;
// The worktree's git-ignored data/ folder.
const SCRATCH = new URL("../../../../../data/h6/", import.meta.url);

async function withoutLine(directory: URL): Promise<string[]> {
  const later = (await migrationFiles(directory)).filter((file) => Number(file.slice(0, 3)) > LAST_WITHOUT_LINE);
  const lines = await Promise.all(later.map(async (file) =>
    (await readFile(new URL(file, directory), "utf8")).split("\n")[0]!.replace(/\r$/, "")));
  return later.filter((_file, index) => !BACK_LINE.test(lines[index]!));
}

const cleanups: string[] = [];
afterEach(async () => { while (cleanups.length) await rm(cleanups.pop()!, { recursive: true, force: true }); });

it("finds the line in every migration after 047", async () => {
  expect(await withoutLine(new URL("../migrations/", import.meta.url))).toEqual([]);
});

it("names a later migration whose first line is missing or says something else", async () => {
  await mkdir(SCRATCH, { recursive: true });
  const path = await mkdtemp(fileURLToPath(new URL("case-", SCRATCH)));
  cleanups.push(path);
  const directory = pathToFileURL(`${path}/`);
  const files: Record<string, string> = {
    "047_old.sql": "SELECT 1;",
    "048_yes.sql": "-- back: yes\nSELECT 1;",
    "049_no.sql": "-- back: no: the README section\nSELECT 1;",
    "050_none.sql": "SELECT 1;",
    "051_second_line.sql": "-- a note\n-- back: yes\n",
    "052_no_reason.sql": "-- back: no\n",
    "053_more.sql": "-- back: yes, mostly\n",
    // The script takes off a carriage return and nothing else (F-T-051-1035).
    "054_blank.sql": "-- back: yes \n",
    "055_return.sql": "-- back: yes\r\n",
  };
  await Promise.all(Object.entries(files).map(([name, sql]) => writeFile(new URL(name, directory), sql)));
  expect(await withoutLine(directory)).toEqual(
    ["050_none.sql", "051_second_line.sql", "052_no_reason.sql", "053_more.sql", "054_blank.sql"]);
});
