import type { SocketStatus } from "../events/eventSocket";
import type { CallRuntime } from "./callRuntime";

/** The slice of React Native's `AppState` the foreground trigger uses. */
export interface AppStateLike {
  addEventListener(type: "change", handler: (state: string) => void): { remove(): void };
}

/** Socket open: re-read every known live call over REST (a cancel or end may have been lost in the gap). */
export function refreshOnSocketStatus(runtime: CallRuntime | null, status: SocketStatus): void {
  if (status === "open") runtime?.controller.refresh();
}

/** Calls `onForeground` whenever the app becomes active. Returns the cleanup. */
export function watchForeground(appState: AppStateLike, onForeground: () => void): () => void {
  const subscription = appState.addEventListener("change", (state) => {
    if (state === "active") onForeground();
  });
  return () => subscription.remove();
}
