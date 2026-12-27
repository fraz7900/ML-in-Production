// Plants one fault (FAULT=<name>) into friends.ts in memory only; no file of the repository is changed.
const LINE = `(!friendCallsEnabled && body.introPromptId === "voice_later") ||\n    `;
const REFUSE = `if (!friendCallsEnabled && body.introPromptId === "voice_later") throw new HttpError(400, "invalid_request");`;
const BEFORE_404 = `  const accounts = await readAccounts(db, me, body.to);\n  const sender = accounts.get(me);\n  const target`;
const AFTER_409 = `orderedPair(me, body.to))) {\n    throw new HttpError(409, "conflict");\n  }\n`;

const faults = {
  none: [],
  omitted: [[LINE, ""]],
  inverted: [["(!friendCallsEnabled && body.introPromptId", "(friendCallsEnabled && body.introPromptId"]],
  before404: [[LINE, ""], [BEFORE_404, `  ${REFUSE}\n${BEFORE_404}`]],
  after409: [[LINE, ""], [AFTER_409, `${AFTER_409}  ${REFUSE}\n`]],
  every_question: [[`(!friendCallsEnabled && body.introPromptId === "voice_later")`, "(!friendCallsEnabled)"]],
};
const name = process.env.FAULT ?? "none";
const edits = faults[name];
if (!edits) throw new Error(`unknown fault ${name}`);

export default {
  plugins: [{
    name: "planted-fault",
    enforce: "pre",
    transform(code, id) {
      if (!id.split("?")[0].endsWith("/backend/src/friends.ts")) return null;
      const changed = edits.reduce((text, [from, to]) => {
        if (text.split(from).length !== 2) throw new Error(`anchor not found exactly once for ${name}`);
        return text.replace(from, () => to);
      }, code);
      return { code: `${changed}\nprocess.stderr.write("fault_loaded=${name}\\n");\n`, map: null };
    },
  }],
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
};
