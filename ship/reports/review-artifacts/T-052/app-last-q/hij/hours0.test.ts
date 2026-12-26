import { begin, end } from "./phone";
import { hours, random } from "./rule";
beforeEach(begin);
afterEach(end);
test("hours 0", () => hours(0, 4), 300_000);
void random;
