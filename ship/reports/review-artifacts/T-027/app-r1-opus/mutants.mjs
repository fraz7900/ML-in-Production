// Reviewer O: plants one fault at a time in the scratch copy s2, runs the two new test files, puts the file back.
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const app = new URL("./s2/projects/yaarian/apps/mobile/", import.meta.url).pathname;
const SIGNED = "src/SignedInApp.tsx";
const CHAT = "src/screens/ChatScreen.tsx";
const PROFILE = "src/screens/ProfileScreen.tsx";
const CLIENT = "src/api/client.ts";
const WORDS = "src/viewmodel/unfriend.ts";
const mutants = [
  ["cover does not close the question", CHAT, "if (isCovered) setAsking(false);", ""],
  ["chat closes as gone while removing", CHAT, "const gone = !removing && (", "const gone = ("],
  ["second go sends again", CHAT, "if (sendingRemoval.current) return;", ""],
  ["late success not heard", CHAT, `() => onRemoval(friendship, "removed"));`, `() => undefined);`],
  ["link beside the Block question", CHAT, "gone || reportingMessage || blockAsked", "gone || reportingMessage"],
  ["link not disabled while running", CHAT, "disabled={removing} ", ""],
  ["chat reachable under the question", CHAT, "style={reportingMessage || questionUp ? styles.hidden : styles.root}\n          accessibilityElementsHidden={reportingMessage || questionUp}\n          importantForAccessibility={reportingMessage || questionUp ?", "style={reportingMessage ? styles.hidden : styles.root}\n          accessibilityElementsHidden={reportingMessage}\n          importantForAccessibility={reportingMessage ?"],
  ["friends screen gets the raw list", SIGNED, "<FriendsScreen friends={shownFriends}", "<FriendsScreen friends={friends}"],
  ["call layer gets the raw list", SIGNED, "friends={shownFriends.data?.items ?? []}", "friends={friends.data?.items ?? []}"],
  ["landing reads the raw list", SIGNED, "const created = shownFriends.data?.items", "const created = friends.data?.items"],
  ["refused still counts as my doing", SIGNED, "else tried.delete(friendship.id);", ""],
  ["unclear does not read the list", SIGNED, `if (step === "unknown") return reloadFriends();`, `if (step === "unknown") return;`],
  ["success closes another chat", SIGNED, "if (open !== null && open.id !== friendship.id) return reloadFriends();", ""],
  ["success said on any tab", SIGNED, `if (tabRef.current !== "friends") return;`, ""],
  ["asked memory kept", SIGNED, "forgetAsked(scope ?? api, friendship.friend);", ""],
  ["friend memory kept", SIGNED, "forgetFriend(scope ?? api, friendship.friend);", ""],
  ["success does not read the list again", SIGNED, `setTab("friends");\n      leaveChat();`, `setTab("friends");\n      setChatWith(null);`],
  ["no answer counts as refused", WORDS, "error.status >= 400 && error.status < 500", "error.status < 500"],
  ["no time limit", CLIENT, "return await answeredInTime(sending, onLate);", "void onLate; return await sending;"],
  ["everybody accepted is a friend", PROFILE, "reply.items.some(acceptedWithThem) && (await stillFriends())", "reply.items.some(acceptedWithThem)"],
  ["unreadable friends list: not a friend", PROFILE, "          () => true,", "          () => false,"],
  ["full friends list trusted", PROFILE, "list.items.length >= MAX_LIST_ITEMS || ", ""],
  ["late answer of the second read counts", PROFILE, "(await stillFriends());\n        if (!stillWanted()) return;", "(await stillFriends());"],
  ["old accepted request hides my newer one", PROFILE, "const mineOutgoing = items.find(", "const mineOutgoing = reply.items.find("],
  ["friends list read each time", PROFILE, "reply.items.some(acceptedWithThem) && (await stillFriends())", "(await stillFriends()) && reply.items.some(acceptedWithThem)"],
];
let survived = 0;
for (const [name, file, from, to] of mutants) {
  const path = app + file;
  const original = readFileSync(path, "utf8");
  if (original.split(from).length !== 2) {
    console.log(`NOT PLANTED (${original.split(from).length - 1} places): ${name}`);
    continue;
  }
  try {
    writeFileSync(path, original.replace(from, () => to));
    const run = spawnSync("npx", ["--no-install", "jest", "--maxWorkers=2", "__tests__/unfriend.test.ts", "__tests__/unfriendAskAgain.test.ts"], { cwd: app, encoding: "utf8", timeout: 60_000 });
    const out = run.stdout + run.stderr;
    const red = [...new Set([...out.matchAll(/● (.+)/g)].map((one) => one[1]))];
    const count = /Tests: .*/.exec(out)?.[0] ?? "NO COUNT";
    if (run.status === 0) survived += 1;
    console.log(`${run.status === 0 ? "SURVIVED" : "red     "} ${name} | ${count} | ${red.slice(0, 2).join(" ;; ")}`);
  } finally {
    writeFileSync(path, original);
  }
}
console.log(`survived: ${survived} of ${mutants.length}`);
