// Reviewer: a copy "repaired" whose line rule reads the blocked people of the line once, not for each candidate.
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const project = join(here, "../../projects/yaarian");
const root = join(here, "copies/repaired");
const target = join(root, "services/backend");
if (existsSync(root)) throw new Error("exists");
mkdirSync(target, { recursive: true });
for (const part of ["src", "migrations", "docs", "test-fixtures", "package.json", "tsconfig.json"]) {
  if (existsSync(join(project, "services/backend", part))) cpSync(join(project, "services/backend", part), join(target, part), { recursive: true });
}
symlinkSync(join(project, "node_modules"), join(root, "node_modules"));
const file = join(target, "src/db.ts");
const source = readFileSync(file, "utf8");
const from = source.indexOf("export const lineBlockedSql");
const to = source.indexOf("export async function lineBlocked(");
if (from < 0 || to < from) throw new Error("not found");
const repaired = `export const lineBlockedSql = (viewer: string, other: string) => \`(\${other} IN (
    SELECT CASE WHEN b.blocker = old.id THEN b.target ELSE b.blocker END
    FROM accounts mine JOIN accounts old ON old.line_id = mine.line_id AND old.status = 'closed'
    JOIN blocks b ON b.blocker = old.id OR b.target = old.id WHERE mine.id = \${viewer})
  AND \${other} NOT IN (SELECT CASE WHEN f.account_a = \${viewer} THEN f.account_b ELSE f.account_a END FROM friendships f
    WHERE f.removed_at IS NULL AND (f.account_a = \${viewer} OR f.account_b = \${viewer}))
  AND \${other} NOT IN (SELECT CASE WHEN p.sender = \${viewer} THEN p.recipient ELSE p.sender END FROM friend_requests p
    WHERE p.status = 'pending' AND p.expires_at > statement_timestamp() AND NOT p.held
    AND (p.sender = \${viewer} OR p.recipient = \${viewer})))\`;

`;
writeFileSync(file, source.slice(0, from) + repaired + source.slice(to));
for (const probe of ["s4-dos.test.ts", "s4-views.test.ts"]) cpSync(join(here, "probes", probe), join(target, "src", probe));
console.log("ready");
