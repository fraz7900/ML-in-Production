import { begin, end } from "./phone2";
import { orders2 } from "./orders2";
beforeEach(begin);
afterEach(end);
test("orders 1", () => orders2(1001, Number(process.env.ROUNDS ?? 60)), 500_000);
