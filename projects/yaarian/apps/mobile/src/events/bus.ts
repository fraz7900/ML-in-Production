import type { ServerEvent } from "@yaarian/shared";

export type EventListener = (event: ServerEvent) => void;

/** Fans one WebSocket stream out to the screens that care (chat, requests, consent, calls). */
export class EventBus {
  private listeners: readonly EventListener[] = [];

  subscribe(listener: EventListener): () => void {
    this.listeners = [...this.listeners, listener];
    return () => {
      this.listeners = this.listeners.filter((item) => item !== listener);
    };
  }

  publish(event: ServerEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}
