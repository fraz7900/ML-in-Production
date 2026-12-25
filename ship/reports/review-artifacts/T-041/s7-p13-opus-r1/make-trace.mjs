// Puts a trace (SIM_TRACE=1) into my copy of round 1's simulation. Run once.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const file = join(dirname(fileURLToPath(import.meta.url)), "probes/sim.probe.test.ts");
const changes = [
  ["  const broken: string[] = [];\n", `  const broken: string[] = [];
  const say = (line: string): void => void (process.env.SIM_TRACE ? process.stdout.write(\`T \${(at() / 1000).toFixed(2)} \${line}\\n\`) : undefined);
  const traced = <T extends object>(who: string, target: T): T => new Proxy(target, { get: (object, key) => {
    const value = Reflect.get(object, key) as unknown;
    if (typeof value !== "function") return value;
    return (...args: unknown[]) => {
      const n = \`\${who}.\${String(key)}(\${args.map((arg) => (typeof arg === "string" ? arg.replace(/0{5,}/, "") : typeof arg)).join(",")})\`;
      say(\`-> \${n}\`);
      const made = (value as (...given: unknown[]) => unknown).apply(object, args);
      if (made instanceof Promise) void made.then(() => say(\`<- \${n} ok\`), (error: unknown) => say(\`<- \${n} failed \${String((error as { status?: number }).status)}\`));
      return made;
    };
  } });
`],
  ["    const publish = () => (over", "    say(`server: ${request.id.replace(/0{5,}/, \"\")} is ${request.status}${lost ? \", event lost\" : \"\"}`);\n    const publish = () => (over"],
  ["  const calls = (by: \"app\" | \"controller\"): PracticeCallApi => ({", "  const calls = (by: \"app\" | \"controller\"): PracticeCallApi => traced(by, {"],
  ["      return rpc(null, signal, () => (endCall(row!), view(row!)));\n    },\n  });", "      return rpc(null, signal, () => (endCall(row!), view(row!)));\n    },\n  } as PracticeCallApi);"],
  ["      api, endCall: server.end,", "      api: traced(\"api\", api), endCall: server.end,"],
  ["  controller.subscribe((snapshot) => {\n    const row", "  controller.subscribe((shot) => say(`controller ${shot.phase} ${String(shot.callId).replace(/0{5,}/, \"\")} overlay=${String(shot.overlay)}`));\n  runtime.subscribe((shot) => say(`asker ${shot.phase} ${String(shot.refusal)}`));\n  controller.subscribe((snapshot) => {\n    const row"],
];
let text = readFileSync(file, "utf8");
for (const [from, to] of changes) {
  if (text.split(from).length !== 2) throw new Error(`does not fit once: ${from}`);
  text = text.replace(from, () => to);
}
writeFileSync(file, text);
