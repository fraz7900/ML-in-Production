# Opus delta review: T-052 slow tests, last narrow pass (D-601)

**PASS** at `52e3ef6bd987294936ff94c85b63018de0376341`, delta from `88f53c446efbec83abc02a35daa4e1631e38379e`.
No new findings. F-T-052-1780 and F-T-052-1781 are fixed.

## 1. F-T-052-1780: closed
Limit 200,000 rows. Every red is the assertion "expected N to be less than 200000", and every fault still shows the right ten people.

| Fault in `read.ts` | Rows | One answer | Test |
|---|---|---|---|
| none | 88,121 | 9 ms | green |
| `astra`: the last review's fault | 3,266,831 | 524 ms | red |
| `plain`: the count moved up into the barred list | 3,256,031 | 152 ms | red |
| `filter`: `count(*) FILTER` over all reports | 3,248,831 | 115 ms | red |
| `slice`: no LIMIT, page cut in the program | 6,463,401 | 347 ms | red |
| `each`: one query sent per barred person | 3,302,631 | 1,005 ms | red |
| `group`: join and GROUP BY before the page | 6,474,031 | 111 ms | red |
| `blocked`: "reporter blocked" for all 800 | 3,294,731 | 180 ms | red |
| `array`: `array_positions` over one gathered array | 52,033 | 50 ms | green |
| `cheap`: one GROUP BY over reports, hashed | 55,231 | 7 ms | green |

Room: 2.3 times below the limit, and the smallest fault is 16 times above it. The unchanged query stays green without ANALYZE
(105,541) and with a cheaper random page, small work_mem, no merge join, or no materialize and memoize (88,121 each). It goes
over the limit only when the planner is forbidden hash joins, nested loops or index scans; no test or config here does that.

**The author's known limit** (work inside one expression) is real, but no finding: `array` takes 50 ms, so the old 500 ms limit
would not have caught it either, and no rule is broken. `cheap` is a good query, not a fault.

## 2. The small case holds the counter: yes
With the old counter it is red: "expected 9000 to be greater than 200000" (r02, r12).

## 3. F-T-052-1781: closed
Clean-up 69 ms, against 10,067 ms with the argument dropped again. The test still proves its name: an answer that also tells a
code is red, and so is `not_stored` in place of `unsure` (c3, c4). The mock still refuses the COMMIT itself.

## 4. Nothing caught before passes now
By reading: the new count contains every term of the old one and the upper limit is the same, so what was over it still is. The
lower check (over 4,000) is easier to pass, but scanning the 5,000 accounts passed it before too. The `i` flag only adds looks.
In `codes.test.ts` only the mock's `release` changed.

## Run
Both files 24 passed, `src/staff` 552 passed, typecheck and lint exit 0. Each fault ran once. Not run: the whole suite, as the
brief says. No tracked file changed. Both databases are gone (drop.log). Scratch kept: `faults.mjs`, `run1.sh`, logs.
