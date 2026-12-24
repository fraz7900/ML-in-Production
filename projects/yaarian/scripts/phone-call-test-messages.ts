import { basename } from "node:path";

import type { Leftover } from "./phone-test-cleanup.js";
import { STOP_CMD } from "./phone-test-stop.js";

export interface StepDef {
  num: number;
  name: string;
  run: () => Promise<string | null>;
}

export async function runSteps(
  steps: StepDef[],
  say: (line: string) => void,
  signal: AbortSignal,
  onError: (step: StepDef, error: unknown) => string,
): Promise<boolean> {
  for (const step of steps) {
    if (signal.aborted) return false;
    let err: string | null;
    try {
      err = await step.run();
    } catch (thrown) {
      if (signal.aborted) return false;
      err = onError(step, thrown);
    }
    if (signal.aborted) return false;
    if (err !== null) {
      say(`Step ${step.num}: ${step.name} ... failed: ${err}`);
      return false;
    }
    say(`Step ${step.num}: ${step.name} ... done`);
  }
  return !signal.aborted;
}

function collectErrorMessages(error: unknown): string[] {
  const messages: string[] = [];
  if (error instanceof Error) {
    messages.push(error.message);
    if (error instanceof AggregateError) {
      for (const inner of error.errors) {
        if (inner instanceof Error) messages.push(inner.message);
      }
    }
  }
  return messages;
}

export function backendLeftoversFromError(error: unknown, plannedDb?: string, backendPid?: number): Leftover[] {
  const messages = collectErrorMessages(error);
  const found: Leftover[] = [];
  if (backendPid !== undefined && messages.some((m) => m.includes(`child process ${backendPid} could not be stopped`))) {
    found.push({ label: `Backend (pid ${backendPid})`, command: `kill ${backendPid}` });
  }
  if (plannedDb !== undefined && messages.some((m) => m.includes(`could not drop run-owned test database ${plannedDb}`))) {
    found.push({ label: `Database ${plannedDb}`, command: STOP_CMD });
  }
  if (plannedDb !== undefined && messages.some((m) => m.includes(`it may exist: ${plannedDb}`))) {
    found.push({ label: `Database ${plannedDb} (perhaps there: Postgres did not confirm that it was made)`, command: STOP_CMD });
  }
  return found;
}

export function formatBackendStepFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("could not allocate a local HTTP port")) {
    return "could not allocate a local port for the backend. Close unused servers and try again.";
  }
  if (message.includes("it may exist: ")) {
    return "Postgres did not confirm that the test database was made. Check that the local stack runs, then run --stop.";
  }
  const refused = /Postgres refused \(code (\w{5})\)/.exec(message);
  if (refused) {
    return `Postgres refused to make the test database (code ${refused[1]}); nothing was made. Look at the Postgres log (docker compose -f infra/docker-compose.yml logs postgres).`;
  }
  if (message.includes("could not create isolated test database")) {
    return "could not reach shared Postgres on 127.0.0.1:5432. Start the local stack and try again.";
  }
  if (message.includes("/health never became ready")) {
    return "backend did not become ready in time. Check Postgres, Redis, and LiveKit, then try again.";
  }
  if (message.includes("/health response failed validation")) {
    return "backend /health returned an unexpected reply. Check local ports and try again.";
  }
  return "backend failed to start. Check Postgres, Redis, and LiveKit, then try again.";
}

export function formatMetroStepFailure(error: unknown, logPath: string): string {
  const message = error instanceof Error ? error.message : "";
  // Never the whole path: it holds the name of the person's home folder.
  const shown = `data/${basename(logPath)}`;
  // A file of an earlier run would be read as this one's.
  const look = message.includes("(no log written)") ? "Its log could not be written (check data/)" : `Check ${shown}`;
  if (message.includes("exited before listening")) {
    return `Metro exited before listening on 127.0.0.1:8081. ${look} and try again.`;
  }
  if (message.includes("did not become ready")) {
    return `Metro did not become ready on 127.0.0.1:8081. ${look} and try again.`;
  }
  return "Metro step failed for a cause that was not recognised. Run again; if it repeats, run --stop.";
}

export function formatStepFailure(step: number, error: unknown, logPath: string): string {
  if (step === 4) return formatMetroStepFailure(error, logPath);
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (step === 6 && (code === "EISDIR" || code === "EACCES")) {
    return "could not read the APK file. Check that --apk names a readable file.";
  }
  return "the cause was not recognised. Replug the phones and run again; if it repeats, run --stop.";
}
