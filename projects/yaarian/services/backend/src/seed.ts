import { randomBytes } from "node:crypto";

import { ProfileCard, newOpaqueId } from "@yaarian/shared";
import { Pool } from "pg";

import { digest, SESSION_TTL_SECONDS } from "./auth/replace.js";
import { INTERESTS, LANGUAGES, usesCatalog } from "./catalog.js";
import { readConfig } from "./config.js";
import { migrate, transact } from "./db.js";

export async function seedProfiles(pool: Pool): Promise<void> {
  await transact(pool, async (db) => {
    for (let index = 0; index < 32; index++) {
      const profile = ProfileCard.parse({
        accountId: newOpaqueId("acct"), handle: `chai_moth_${index + 1}`,
        interests: [INTERESTS[index % INTERESTS.length]], languages: [LANGUAGES[index % LANGUAGES.length], "en"],
      });
      if (!usesCatalog(profile.interests, profile.languages)) throw new Error("invalid fixture catalog");
      await db.query(`
        INSERT INTO accounts (id, handle, terms_version, declared_adult, interests, languages, profile_set)
        VALUES ($1, $2, '2026-12-16', true, $3, $4, true) ON CONFLICT DO NOTHING
      `, [profile.accountId, profile.handle, profile.interests, [...new Set(profile.languages)]]);
      // Others see an account only while it has a sign-in (T-048 S6). A sample gets one whose token nobody has: it is
      // random, and only its digest is kept. Only an account that is surely a sample: a handle of this list, no phone
      // and no sign-in of any kind, which also covers samples of an earlier seed.
      await db.query(`
        INSERT INTO sessions SELECT $2, id, clock_timestamp() + make_interval(secs => $3) FROM accounts
        WHERE handle = $1 AND install_hash IS NULL AND NOT EXISTS (SELECT 1 FROM sessions WHERE account_id = accounts.id)
      `, [profile.handle, digest(randomBytes(32).toString("base64url")), SESSION_TTL_SECONDS]);
    }
  });
}

if (import.meta.main) {
  try {
    const config = readConfig();
    if (!config.allowLocalDev) throw new Error("development only");
    const pool = new Pool({ connectionString: config.DATABASE_URL });
    try {
      await migrate(pool);
      await seedProfiles(pool);
    } finally {
      await pool.end();
    }
  } catch {
    process.stderr.write("seed_failed\n");
    process.exitCode = 1;
  }
}
