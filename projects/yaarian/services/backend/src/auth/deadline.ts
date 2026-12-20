export interface Deadline { readonly expiresAt: number }
export const deadlineAfter = (budgetMs: number, startedAt = performance.now()): Deadline => ({ expiresAt: startedAt + budgetMs });
