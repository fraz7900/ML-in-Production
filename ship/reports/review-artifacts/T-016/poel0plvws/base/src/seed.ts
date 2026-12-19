import { ProfileCard, newOpaqueId } from "@yaarian/shared";
import { Pool } from "pg";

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
