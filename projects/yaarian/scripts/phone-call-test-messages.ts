export function formatBackendStepFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("could not allocate a local HTTP port")) {
    return "could not allocate a local port for the backend. Close unused servers and try again.";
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
  if (message.includes("exited before listening")) {
    return `Metro exited before listening on 127.0.0.1:8081. Check ${logPath} and try again.`;
  }
  if (message.includes("did not become ready")) {
    return `Metro did not become ready on 127.0.0.1:8081. Check ${logPath} and try again.`;
  }
  return `Metro failed to start. Check ${logPath} and try again.`;
}
