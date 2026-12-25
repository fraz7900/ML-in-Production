/**
 * Tells every listener, whatever the others do (F-T-041-2403): one that throws never stops the Block or the "End" being
 * carried out. Its error is dropped here, because nothing about a person or a call is logged.
 */
export function notify<L>(listeners: readonly L[], tell: (listener: L) => void): void {
  for (const listener of listeners) {
    try {
      tell(listener);
    } catch {
      // The listener's own trouble: see above.
    }
  }
}
