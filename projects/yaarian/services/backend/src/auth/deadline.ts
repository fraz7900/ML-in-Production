import type { FastifyRequest } from "fastify";

import { HttpError } from "../http.js";

// W5 and D-146 count body, pool wait and auth against the consent-route budget.
export const REQUEST_BUDGET_MS = 2_000;
export const AUTH_STATEMENT_CAP_MS = 1_500;
export const AUTH_LOCK_CAP_MS = 1_000;
/** Extra time a client-side expiry waits after the server statement cap before it discards the connection. */
export const AUTH_CLIENT_MARGIN_MS = 250;

/** Absolute point on the monotonic `performance.now()` clock. */
export interface Deadline { readonly expiresAt: number }

export const deadlineAfter = (budgetMs: number, startedAt = performance.now()): Deadline =>
  ({ expiresAt: startedAt + budgetMs });

export const remainingMs = (deadline: Deadline, now = performance.now()): number => deadline.expiresAt - now;

export const budgetExpired = (): HttpError => new HttpError(503, "internal");

const ingress = new WeakMap<FastifyRequest, Deadline>();

/** onRequest hook: stamp the budget before the body is read, so body time is spent from the same budget. */
export function markIngress(request: FastifyRequest): void {
  if (/^\/v[123]\/friendships\/:id\/call-consent(?:\/confirm)?$/.test(request.routeOptions.url ?? "")) {
    ingress.set(request, deadlineAfter(REQUEST_BUDGET_MS));
  }
}

export const requestDeadline = (request: FastifyRequest): Deadline | undefined => ingress.get(request);
