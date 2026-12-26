// Which buttons the walk draws on a screen (by its title) but never presses there: dead there, nobody notices.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const { drawn, used } = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "pairs.json"), "utf8"));
const pressed = new Set(used);
const missed = drawn.filter((one) => !pressed.has(one));
console.log(`${drawn.length} drawn, ${used.length} pressed, ${missed.length} not pressed on that screen\n${missed.join("\n")}`);
