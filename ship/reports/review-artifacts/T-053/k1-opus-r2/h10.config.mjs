// Delta review of T-051 H10 at ee828a18: the probe, and each fault as its own project, planted while a module loads.
const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const CODE = ["src/auth/invitations.test.ts"];
const inv = (from, to) => ({ edits: [["auth/invitations.ts", from, to]] });
const rep = (from, to) => ({ edits: [["auth/replace.ts", from, to]] });
const DEL = '"DELETE FROM invitations WHERE code_hash = $1 RETURNING expires_at > clock_timestamp() AS good"';

const FAULTS = {
  "time-in-the-where": inv(DEL, '"DELETE FROM invitations WHERE code_hash = $1 AND expires_at > clock_timestamp() RETURNING true AS good"'),
  "time-of-the-start": inv(DEL, '"DELETE FROM invitations WHERE code_hash = $1 RETURNING expires_at > now() AS good"'),
  "any-row-is-good": inv("return claimed?.good === true;", "return claimed !== undefined;"),
  "marked-not-deleted": inv(DEL, '"UPDATE invitations SET expires_at = now() WHERE code_hash = $1 RETURNING expires_at > clock_timestamp() OR true AS good"'),
  "expired-refusal-commits": rep('throw new HttpError(403, "invitation_required");', 'throw Object.assign(new HttpError(403, "invitation_required"), { commit: true });'),
  "taken-handle-commits": rep('if (!found) throw new HttpError(409, "conflict");', 'if (!found) throw Object.assign(new HttpError(409, "conflict"), { commit: true });'),
  "restart-forgotten": rep("    if (claimed) throw new Restart();\n", ""),
  "second-look-forgotten": rep("      found = await findByPhone(db, input.installHash);\n      if (!found) throw new HttpError(403", "      if (!found) throw new HttpError(403"),
  "suspended-needs-a-code": rep("if (!found && config.INVITATION_REQUIRED) {", 'if ((!found || found.status !== "active") && config.INVITATION_REQUIRED) {'),
  "long-code-said-otherwise": { edits: [["auth/routes.ts", '    await rate.check("registerGlobal", "all");\n', '    if (services.config.INVITATION_REQUIRED && String(request.headers[INVITATION_HEADER.toLowerCase()] ?? "x").length > 40) throw new HttpError(400, "invalid_request");\n    await rate.check("registerGlobal", "all");\n']] },
  "scan-old-pattern": { edits: [["lock-sites.ts", "/\\binvitations\\b/i.test(text) &&", "/\\b(?:FROM|INTO|UPDATE|JOIN|TABLE)\\s+(?:ONLY\\s+)?invitations\\b/i.test(text) &&"]] },
  "scan-any-path-passes": { edits: [["lock-sites.ts", "!/^\\.{1,2}\\/[\\w./-]+$/.test(text)", "!/\\//.test(text)"]] },
};

const plant = (name) => ({
  name: `h10-r2-${name}`, enforce: "pre",
  transform(code, id) {
    if (!id.startsWith(`${BACKEND}/src/`)) return undefined;
    const file = id.slice(`${BACKEND}/src/`.length).split("?")[0];
    let changed = code;
    for (const [target, from, to] of FAULTS[name].edits) {
      if (target !== file) continue;
      if (changed.split(from).length !== 2) throw new Error(`fault ${name} does not fit ${file}`);
      changed = changed.replace(from, () => to);
    }
    if (changed === code) return undefined;
    process.stderr.write(`APPLIED ${name} ${file}\n`);
    return { code: changed, map: null };
  },
});
const packages = {
  name: "h10-r2-packages", enforce: "pre",
  resolveId(source, importer) {
    if (importer?.startsWith(HERE) && !/^(\.|\/|@src\/|node:)/.test(source)) return this.resolve(source, `${BACKEND}/src/app.ts`, { skipSelf: true });
    return undefined;
  },
};
const limits = { testTimeout: 40_000, hookTimeout: 40_000, fsModuleCache: false };

export default {
  root: BACKEND,
  cacheDir: `${HERE}cache/h10`,
  test: {
    projects: [
      { root: BACKEND, resolve: { alias: [{ find: /^@src\//, replacement: `${BACKEND}/src/` }] }, server: { fs: { strict: false } }, plugins: [packages],
        test: { ...limits, name: "h10", dir: HERE, include: [`${HERE}h10.probe.test.ts`] } },
      ...Object.keys(FAULTS).map((name) => ({ root: BACKEND, plugins: [plant(name)], test: { ...limits, name: `fault-${name}`, include: CODE } })),
    ],
  },
};
