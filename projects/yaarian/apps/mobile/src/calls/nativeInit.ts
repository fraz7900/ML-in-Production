export interface NativeInitDeps {
  /** Installs the credential egress guard (idempotent). */
  installGuard(): unknown;
  /** Registers the LiveKit React Native globals (WebRTC, audio session helpers) once. */
  registerGlobals(): void;
}

/**
 * Process startup for calls. The egress guard goes in BEFORE the LiveKit globals are registered and before any call can
 * start. The SDK module itself may evaluate earlier (its entry import is static) but issues no request at evaluation; the
 * guard is also installed lazily when a call runtime is created, and `connectRoom` refuses without an installed guard.
 * Idempotent once it succeeded; a failure is a fixed error and may be retried.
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
