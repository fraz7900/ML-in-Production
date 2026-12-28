// Saves the exact text of my commands that dcg refused, from my own transcript.
import { readFileSync, writeFileSync } from "node:fs";

const lines = readFileSync(process.argv[2]!, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
const blocks = lines.flatMap((line) => (Array.isArray(line.message?.content) ? line.message.content : []));
const refused = new Set(blocks.filter((one) => one.type === "tool_result" && JSON.stringify(one.content).includes("BLOCKED by dcg")).map((one) => one.tool_use_id));
const seen = new Map(blocks.filter((one) => one.type === "tool_use" && refused.has(one.id)).map((one) => [one.id, one.input.command as string]));
writeFileSync(new URL("blocked-commands.txt", import.meta.url), [...seen].map(([id, command]) => `=== ${id}\n${command}\n`).join("\n"));
console.log(refused.size, seen.size);
