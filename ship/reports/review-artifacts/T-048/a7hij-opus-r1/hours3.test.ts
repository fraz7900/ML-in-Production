import { begin, end } from "./phone";
import { hours, random } from "./rule";
beforeEach(begin);
afterEach(end);
test("hours 3", () => hours(3, 4), 300_000);
void random;
