// Round-2 mutation runner for T-019.1a (scratch only). Usage: node mut2.mjs ROOT [name...]
// ROOT = scratch dir holding head/ (git archive 4362354) and media.head.ts (pristine copy).
// Applies each mutant to head's rooms/media.ts, runs ONLY the committed slice tests, restores the file.
import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";

const root = process.argv[2];
const backend = `${root}/head/projects/yaarian/services/backend`;
const target = `${backend}/src/rooms/media.ts`;
const pristine = `${root}/media.head.ts`;

const mutants = {
  // Round-1 mutants (mutation-summary.txt), re-expressed against the head text.
  follow: [['redirect: "manual"', 'redirect: "follow"']],
  noTimeout: [[" signal: AbortSignal.timeout(RPC_TIMEOUT_MS),", ""]],
  occupiedLoose: [["return participantsReply.parse(await rpc(\"ListParticipants\", { roomAdmin: true, room: callId },",
    "return z.object({ participants: z.array(z.unknown()) }).parse(await rpc(\"ListParticipants\", { roomAdmin: true, room: callId },"]],
  partIdentOpt: [["identity: z.string().min(1), sid", "identity: z.string().optional(), sid"]],
  partSidNoMin: [["const participantReply = z.object({ identity: z.string().min(1), sid: z.string().min(1) })",
    "const participantReply = z.object({ identity: z.string().min(1), sid: z.string() })"]],
  partsWideGrant: [["rpc(\"ListParticipants\", { roomAdmin: true, room }, { room })",
    "rpc(\"ListParticipants\", { roomAdmin: true, roomList: true, room }, { room })"]],
  removeWideGrant: [["await rpc(\"RemoveParticipant\", { roomAdmin: true, room }, { room, identity })",
    "await rpc(\"RemoveParticipant\", { roomAdmin: true, roomCreate: true, room }, { room, identity })"]],
  probeFirst: [["const room = named[0];", "const room = (await rooms([callId]))[0];"]],
  removeSwallow: [["await rpc(\"RemoveParticipant\", { roomAdmin: true, room }, { room, identity });",
    "await rpc(\"RemoveParticipant\", { roomAdmin: true, room }, { room, identity }).catch(() => undefined);"]],
  roomsSwallow: [["return roomsReply.parse(await rpc(\"ListRooms\", { roomList: true }, { names })).rooms;",
    "try { return roomsReply.parse(await rpc(\"ListRooms\", { roomList: true }, { names })).rooms; } catch { return []; }"]],
  sidNoMin: [["const roomReply = z.object({ name: z.string().min(1), sid: z.string().min(1),",
    "const roomReply = z.object({ name: z.string().min(1), sid: z.string(),"]],
  // Round-2 mutants: revert each part of the fix.
  roomsDefault: [["const roomsReply = z.object({ rooms: z.array(roomReply) });",
    "const roomsReply = z.object({ rooms: z.array(roomReply).default([]) });"]],
  partsDefault: [["const participantsReply = z.object({ participants: z.array(participantReply) });",
    "const participantsReply = z.object({ participants: z.array(participantReply).default([]) });"]],
  roomNameNoMin: [["const roomReply = z.object({ name: z.string().min(1),", "const roomReply = z.object({ name: z.string(),"]],
  identNoMin: [["identity: z.string().min(1), sid", "identity: z.string(), sid"]],
  occupiedIdentLoose: [["return participantsReply.parse(await rpc(\"ListParticipants\", { roomAdmin: true, room: callId },",
    "return z.object({ participants: z.array(z.object({ identity: z.string(), sid: z.string().min(1) })) }).parse(await rpc(\"ListParticipants\", { roomAdmin: true, room: callId },"]],
  dupFirst: [["if (named.length > 1) throw new HttpError(503, \"internal\");", ""]],
  dupNull: [["if (named.length > 1) throw new HttpError(503, \"internal\");", "if (named.length > 1) return null;"]],
  sendNoSid: [["return { sid: await services.media.open(callId, nonce) };",
    "await services.media.open(callId, nonce); return {} as never;"]],
  sendEmptySid: [["return { sid: await services.media.open(callId, nonce) };",
    "await services.media.open(callId, nonce); return { sid: \"\" };"]],
  partsStrip: [["return participantsReply.parse(await rpc(\"ListParticipants\", { roomAdmin: true, room }, { room })).participants;",
    "return participantsReply.parse(await rpc(\"ListParticipants\", { roomAdmin: true, room }, { room })).participants.filter((p) => p.identity !== \"cp_x\");"]],
};

const names = process.argv.length > 3 ? process.argv.slice(3) : Object.keys(mutants);
const original = readFileSync(pristine, "utf8");
for (const name of names) {
  let text = original;
  for (const [from, to] of mutants[name]) {
    if (!text.includes(from)) throw new Error(`[${name}] pattern not found: ${from}`);
    text = text.replace(from, to);
  }
  writeFileSync(target, text);
  let out;
  try {
    out = execFileSync("npx", ["vitest", "run", "src/media.test.ts", "src/room-generation.test.ts"],
      { cwd: backend, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: process.env });
  } catch (error) {
    out = `${error.stdout ?? ""}${error.stderr ?? ""}`;
  } finally {
    copyFileSync(pristine, target);
  }
  writeFileSync(`${root}/mut2-${name}.log`, out);
  const summary = (out.match(/^\s+Tests .*$/m) ?? ["(no summary)"])[0].trim();
  const failed = [...new Set(out.split("\n").filter((l) => /^\s+×/.test(l)).map((l) => l.trim().replace(/ \d+ms$/, "")))];
  console.log(`[${name}] ${summary}${summary.includes("failed") ? " KILLED" : " SURVIVED"}`);
  for (const line of failed.slice(0, 6)) console.log(`    ${line}`);
}
