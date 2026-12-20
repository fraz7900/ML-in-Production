// Entry point of the supply-chain guard (T-022, D-026). Usage (from projects/yaarian): node scripts/check-pnpm-guards.mjs
// The checks are in ./pnpm-guard-checks.mjs and run on import. Whatever they throw (an unreadable file, an edited
// approved list) ends here as ONE stable line and exit 1: a raw error would print absolute paths and a stack trace
// (F-T-022-803). A failure with a message that is safe to print is a GuardError; any other error prints only its code.
import { GuardError } from "./pnpm-guard-exclude.mjs";

try {
  await import("./pnpm-guard-checks.mjs");
} catch (error) {
  const detail = error instanceof GuardError ? error.message : `unexpected error${typeof error?.code === "string" ? ` (${error.code})` : ""}`;
  console.error(`pnpm guard check FAILED:\n- the guard could not complete: ${detail}`);
  process.exit(1);
}
