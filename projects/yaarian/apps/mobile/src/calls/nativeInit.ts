export interface NativeInitDeps {
  /** Installs the credential egress guard (idempotent). */
  installGuard(): unknown;
  /** Registers the LiveKit React Native globals (WebRTC, audio session helpers) once. */
  registerGlobals(): void;
}

/**
 * Process startup for calls. The egress guard goes in BEFORE the LiveKit globals are registered, so no SDK code can run
 * ahead of it. Idempotent once it succeeded; a failure is a fixed error and may be retried.
 */
export function createCallNativeInit(deps: NativeInitDeps): () => void {
  let done = false;
  return () => {
    if (done) return;
    try {
      deps.installGuard();
      deps.registerGlobals();
    } catch {
      throw new Error("call_native_init_failed");
    }
    done = true;
  };
}
