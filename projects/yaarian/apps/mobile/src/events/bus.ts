import type { ServerEvent, ServerEventV2 } from "@yaarian/shared";

/** A v1 session publishes `ServerEvent`s and a v2 session `ServerEventV2`s (T-028); the non-consent members differ only in `v`. */
export type BusEvent = ServerEvent | ServerEventV2;
export type EventListener = (event: BusEvent) => void;

/** Fans one WebSocket stream out to the screens that care (chat, requests, consent, calls). */
export class EventBus {
  private listeners: readonly EventListener[] = [];

  subscribe(listener: EventListener): () => void {
    this.listeners = [...this.listeners, listener];
    return () => {
      this.listeners = this.listeners.filter((item) => item !== listener);
    };
  }

  publish(event: BusEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}
