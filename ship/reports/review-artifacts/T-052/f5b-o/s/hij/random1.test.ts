import { begin, end } from "./phone";
import { hours, random } from "./rule";
beforeEach(begin);
afterEach(end);
test("random 1", () => random(Number(process.env.FIRST ?? 1) + 1 * 100, Number(process.env.ROUNDS ?? 15)), 300_000);
void hours;
