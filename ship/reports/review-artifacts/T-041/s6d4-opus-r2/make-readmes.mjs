// Three faulted copies of the README at 10c9219c, for the faults "readme-*".
import { readFileSync, writeFileSync } from "node:fs";

const HERE = new URL(".", import.meta.url).pathname;
const text = readFileSync(`${HERE}../../projects/yaarian/services/backend/README.md`, "utf8");
const swap = (name, from, to) => {
  if (text.split(from).length !== 2) throw new Error(`${name} does not fit`);
  writeFileSync(`${HERE}README.${name}.md`, text.replace(from, () => to));
};
swap("wrong-switch", "SET enabled = true WHERE kind = 'practice';", "SET enabled = true WHERE kind = 'open';");
swap("added-sql", "**Before a rollback** to a server", "```sql\nSELECT nonsense FROM nowhere;\n```\n\n**Before a rollback** to a server");
swap("row-lost", /^6\. A call with only one person.*\n/m.exec(text)[0], "");
