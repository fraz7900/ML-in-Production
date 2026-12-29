// One planted fault at a time, named by FAULT. It says when it is loaded and fails when its text is not found.
const RULE_LINE = 'AND ${rules.length ? `CASE f.kind ${rules.join(" ")} ELSE false END` : "false"}`;';
const ON_OVER = 'over.addEventListener("abort", () => { clearTimeout(cut); free(); }, { once: true });';
const FAULTS = {
  ownRuleStatement: [[RULE_LINE, "`;"],
    ["return (await files.query<Row>(sql, [account, id])).rows[0];",
      "const may = await files.query(`SELECT 1 FROM files f WHERE f.id = $2 AND CASE f.kind ${kinds.map((k) => `WHEN '${k.name}' THEN (${k.read(\"$1\", \"f\")})`).join(\" \")} ELSE false END`, [account, id]);\n      if (!may.rows.length) return undefined;\n      return (await files.query<Row>(sql, [account, id])).rows[0];"]],
  noRemoved: [["AND f.removed_at IS NULL ", ""]],
  noReplaced: [["AND f.replaced_at IS NULL ", ""]],
  noTakenDown: [["AND f.taken_down_at IS NULL", ""]],
  noViewerState: [["AND v.status = 'active'", ""]],
  elseTrue: [["ELSE false END", "ELSE true END"]],
  thousandAfter: [['await rate.check("fileQuestions", account);\n', ""],
    ["if (!row) throw new HttpError(404, \"not_found\");\n    await",
      "await rate.check(\"fileQuestions\", account);\n    if (!row) throw new HttpError(404, \"not_found\");\n    await"]],
  refusedCounted: [["if (!row) throw new HttpError(404, \"not_found\");\n    await",
    "if (!row) await rate.check(\"filesStranger\", account);\n    if (!row) throw new HttpError(404, \"not_found\");\n    await"]],
  otherRefusal: [['if (!id.success) throw new HttpError(404, "not_found");',
    'if (!id.success) throw new HttpError(400, "invalid_request");']],
  freedAtStatementEnd: [[ON_OVER, 'over.addEventListener("abort", () => clearTimeout(cut), { once: true });\n        free();']],
  freedAtCloseEarly: [["row = await read(account, id.data);",
    'over.addEventListener("abort", free, { once: true });\n      row = await read(account, id.data);'],
    ["if (over.aborted) free();", "if (over.aborted) {}"], [ON_OVER, 'over.addEventListener("abort", () => clearTimeout(cut), { once: true });']],
  noEndWithoutFile: [["if (over.aborted) free();\n      else {",
    'if (over.aborted) free();\n      else if (!row) over.addEventListener("abort", free, { once: true });\n      else {']],
  connectionHeld: [["return (await files.query<Row>(sql, [account, id])).rows[0];",
    "const client = await files.connect();\n      const { rows } = await client.query<Row>(sql, [account, id]);\n      setTimeout(() => client.release(), 20_000).unref();\n      return rows[0];"]],
  typeFromRequest: [[".type(types.get(row.kind)!)", ".type(request.headers[\"content-type\"] ?? types.get(row.kind)!)"]],
  // For the further tests (A7b).
  freedTwice: [["return () => { shared(); mine(); };", "return () => { shared(); mine(); mine(); };"]],
  noEnd: [["() => request.raw.socket.destroy(),", "() => {},"]],
  noSize: [["ANSWER_BASE_MS + (row?.bytes.length ?? 0) / LEAST_BYTES_PER_MS", "ANSWER_BASE_MS"]],
  noSocketWatch: [["waiting.add(end);\n", ""]],
  noFileTime: [["() => request.raw.socket.destroy(),", "() => { if (!row) request.raw.socket.destroy(); },"]],
  noStartCheck: [['if (!NAME.test(name) || !TYPE.test(type) || !rule || types.has(name)) throw new Error("a kind of file is wrong");\n', ""]],
};

const name = process.env.FAULT;
if (!FAULTS[name]) throw new Error(`unknown fault ${name}`);

export default {
  plugins: [{
    name: "fault",
    enforce: "pre",
    transform(code, id) {
      if (!id.endsWith("/src/files/give.ts")) return undefined;
      let changed = code;
      for (const [from, to] of FAULTS[name]) {
        if (!changed.includes(from)) throw new Error(`fault ${name}: text not found`);
        changed = changed.replace(from, () => to);
      }
      process.stderr.write(`FAULT LOADED ${name}\n`);
      return { code: changed, map: null };
    },
  }],
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
};
