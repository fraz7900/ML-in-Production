// For test files that park a create on a lock (T-041 S6d3): on a loaded machine the product's 2 s can run out before the
// test has looked, so there a create gets `createBudget.ms`. Use as the factory of `vi.mock("../auth/deadline.js")`.
import type * as Deadlines from "./auth/deadline.js";

const PRODUCT_CREATE_BUDGET_MS = 2_000;
export const LONG_CREATE_BUDGET_MS = 30_000;
/** A test of the 2 s themselves sets `PRODUCT_CREATE_BUDGET_MS` here. */
export const createBudget = { ms: LONG_CREATE_BUDGET_MS };
export const useProductCreateBudget = (): void => { createBudget.ms = PRODUCT_CREATE_BUDGET_MS; };

export async function longerCreate(original: () => Promise<unknown>) {
  const real = await original() as typeof Deadlines;
  return { ...real, deadlineAfter: (ms: number, from?: number) =>
    real.deadlineAfter(ms === PRODUCT_CREATE_BUDGET_MS ? createBudget.ms : ms, from) };
}
