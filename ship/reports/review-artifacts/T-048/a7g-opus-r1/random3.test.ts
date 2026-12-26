import { begin, end } from "./phone";
import { hours, random } from "./rule";
beforeEach(begin);
afterEach(end);
test("random 3", () => random(Number(process.env.FIRST ?? 1) + 3 * 100, Number(process.env.ROUNDS ?? 15)), 300_000);
void hours;
