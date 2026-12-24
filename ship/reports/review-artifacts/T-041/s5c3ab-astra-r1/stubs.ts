// What the loop imports from calls/routes, db and delivery, answered by the simulated server (model.test.ts).
export interface Backend {
  change(operation: (db: unknown, deliver: unknown) => Promise<unknown>): Promise<unknown>;
  lockCall(db: unknown, id: string): Promise<unknown>;
  current(db: unknown, id: string): Promise<unknown>;
  finishCall(db: unknown, call: { id: string }): Promise<unknown>;
}
let backend: Backend;
export const useBackend = (next: Backend) => { backend = next; };

export const change = (_pool: unknown, operation: (db: unknown, deliver: unknown) => Promise<unknown>) => backend.change(operation);
export const lockCall = (db: unknown, id: string) => backend.lockCall(db, id);
export const one = (db: unknown, _sql: string, args: string[]) => backend.current(db, args[0]!);
export const finishCall = (db: unknown, _deliver: unknown, _services: unknown, call: { id: string }) => backend.finishCall(db, call);
export const callDeadline = () => Number.MAX_SAFE_INTEGER;
