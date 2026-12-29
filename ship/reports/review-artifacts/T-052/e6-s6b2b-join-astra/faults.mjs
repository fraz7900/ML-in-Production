// Only the in-process config reader is changed. The CLI runs in matrix.mjs use the untouched source.
export default {
  test: {testTimeout: 15000, hookTimeout: 15000},
  plugins: [{
    name: "join-faults",
    enforce: "pre",
    transform(source, id) {
      if (id.endsWith("/services/backend/src/files-switch.test.ts")) {
        console.error("[join] added two combined cases to", id);
        return source + `
          it("join all missing limits", () => {
            expect(word({ERASING:"all", FILES:"on"})).toBe("files_limit_setting_required");
          });
          it("join all complete limits", () => {
            expect(word({ERASING:"all", FILES:"on", ...LIMITS})).toBe("files_not_built");
          });
        `;
      }
      if (!id.endsWith("/services/backend/src/config.ts")) return;
      const change = (label, before, after) => {
        if (source.split(before).length !== 2) throw Error("bad target " + label);
        source = source.replace(before, after);
        console.error("[join] loaded", label, id);
      };
      change("reject all with files off", 'const erasing = values.ERASING;',
        'const erasing = values.ERASING; if (erasing === "all" && values.FILES === "off") throw Error("erasing_all_not_built");');
      change("accept ALL", 'ERASING: z.enum(["off", "chats", "all"])', 'ERASING: z.enum(["off", "chats", "all", "ALL"])');
      change("wrong code for files on without all", 'throw Object.assign(new Error(code), { startupCode: code });',
        'throw Object.assign(new Error(code), { startupCode: erasing === "all" ? code : "startup_failed" });');
      change("swap file codes only with all", '? "files_limit_setting_required" : "files_not_built";',
        '? (erasing === "all" ? "files_not_built" : "files_limit_setting_required") : (erasing === "all" ? "files_limit_setting_required" : "files_not_built");');
      return source;
    }
  }]
};
