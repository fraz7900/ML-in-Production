// Does the compiler stop a route that sends the rule's reason as its reply? (Question 3.)
import { callEligibility } from "../../projects/yaarian/packages/shared/dist/index.js";
import { HttpError } from "../../projects/yaarian/services/backend/src/http.js";

export function naiveRoute(facts: unknown): void {
  const decision = callEligibility({ kind: "practice", stage: "accept", facts });
  if (!decision.eligible) throw new HttpError(409, decision.reason);
}

export function friendRouteToday(facts: unknown): void {
  const decision = callEligibility({ kind: "friend", stage: "accept", facts });
  if (!decision.eligible) throw new HttpError(409, decision.reason);
}
