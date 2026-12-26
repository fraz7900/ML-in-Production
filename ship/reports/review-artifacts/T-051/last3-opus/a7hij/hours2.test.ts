import { begin, end } from "./phone";
import { hours, random } from "./rule";
beforeEach(begin);
afterEach(end);
test("hours 2", () => hours(2, 4), 300_000);
void random;
