import { Call, CallAction, CallId, CallRequest, roomTokenResponseSchema } from "@yaarian/shared";
import { z } from "zod";

import type { ApiClient } from "../api/client";
import { allowsLoopback, type AppEnvironment } from "../config";

// Coexist with the base Call schema until the interface-lock slice lands.
const MarkedCall = Call.safeExtend({ acceptedByThisSession: z.boolean().optional() })
  .refine((call) => call.state === "accepted" || call.acceptedByThisSession === undefined);

export type CallView = z.infer<typeof MarkedCall>;

const CALLS = "/v1/calls";
const callPath = (id: CallId) => `${CALLS}/${CallId.parse(id)}`;

export function createCallApi(client: ApiClient, environment: AppEnvironment) {
  const tokenResponse = roomTokenResponseSchema({ allowLocalDev: allowsLoopback(environment) });
  return {
    create: (friendshipId: Call["friendshipId"]) => client.callRequest({
      method: "POST", path: CALLS, body: CallRequest.parse({ friendshipId }), response: MarkedCall,
    }),
    get: (id: CallId, signal?: AbortSignal) => client.callRequest({
      method: "GET", path: callPath(id), response: MarkedCall,
    }, signal),
    action: (id: CallId, action: CallAction["action"]) => client.callRequest({
      method: "POST", path: `${callPath(id)}/actions`, body: CallAction.parse({ callId: id, action }), response: MarkedCall,
    }),
    token: (id: CallId, signal: AbortSignal) => client.callRequest({
      method: "POST", path: `${callPath(id)}/token`, response: tokenResponse,
    }, signal),
    block: (accountId: Call["caller"]) => client.block({ accountId }),
  };
}

export type CallApi = ReturnType<typeof createCallApi>;
