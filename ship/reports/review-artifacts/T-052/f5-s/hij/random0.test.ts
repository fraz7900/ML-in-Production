import { begin, end } from "./phone";
import { hours, random } from "./rule";
beforeEach(begin);
afterEach(end);
test("random 0", () => random(Number(process.env.FIRST ?? 1) + 0 * 100, Number(process.env.ROUNDS ?? 15)), 300_000);
void hours;
