import { begin, end } from "./phone";
import { hours, random } from "./rule";
beforeEach(begin);
afterEach(end);
test("hours 1", () => hours(1, 4), 300_000);
void random;
