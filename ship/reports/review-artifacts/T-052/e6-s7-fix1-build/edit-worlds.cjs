const fs = require("node:fs");
const file = "projects/yaarian/services/backend/src/safety/erase/s7-worlds.test.ts";
let text = fs.readFileSync(file, "utf8");
const swap = (from, to) => {
  if (!text.includes(from)) throw new Error("not found: " + from);
  text = text.replace(from, () => to);
};
swap(`  const d = await w.friends(L, D);\n`, `  // Saved profiles, or nobody is in the list of people and every profile is "not found" in both worlds.
  for (const who of [L, D, E, F, G, H, C]) await w.send("PUT", "/v1/me/profile", who, { interests: ["chess"], languages: ["en"] });
  const d = await w.friends(L, D);
`);
swap(`      for (const url of ["/v1/friendships", "/v1/friend-requests", "/v1/discovery", "/v1/talk-requests", "/v1/me/practice",
        "/v1/me/profile", "/v1/me/call-settings", "/v1/account/status", "/v1/catalog"]) await ask(\`GET \${url}\`, url);
`, `      for (const url of ["/v1/friendships", "/v1/friend-requests", "/v1/talk-requests", "/v1/me/practice", "/v1/me/profile",
        "/v1/me/call-settings", "/v1/account/status", "/v1/catalog"]) await ask(\`GET \${url}\`, url);
      await ask("GET /v1/discovery", "/v1/discovery?languages=en&interests=chess");
`);
swap(`        (await import("node:fs")).appendFileSync("../../../../data/t052-s7/answers-a.txt", \`\${a.join("\\n")}\\n\`);
        (await import("node:fs")).appendFileSync("../../../../data/t052-s7/answers-b.txt", \`\${b.join("\\n")}\\n\`);
`, "");
swap(`has("GET /v1/profiles/C", "@C"), day < 16`, `has("GET /v1/profiles/C", "@C"), has("GET /v1/discovery?languages=en&interests=chess", "@C"), day < 16`);
swap(`\`day \${day}: the answers have content\`).toBeDefined();`, `\`day \${day}: the answers have content\`).toEqual([true, true, true, true, true]);`);
swap(`      expect(differ.slice(0, 12),`, `      (await import("node:fs")).writeFileSync("../../../../data/t052-s7/differ-3.txt", differ.join("\\n"));
      expect(differ.slice(0, 12),`);
fs.writeFileSync(file, text);
