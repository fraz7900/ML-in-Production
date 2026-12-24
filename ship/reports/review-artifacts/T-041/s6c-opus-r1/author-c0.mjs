// The author's S6c0 faults, with those that use the database-wide closing key in the lane that runs one at a time.
const { FAULTS: ALL } = await import(
  "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-041/s6c-author/faults-c0.mjs");
export const FAULTS = Object.fromEntries(Object.entries(ALL).map(([name, fault]) =>
  [name, { ...fault, lane: fault.tests.some((file) => file.includes("block-closing")) ? "closing" : "free" }]));
