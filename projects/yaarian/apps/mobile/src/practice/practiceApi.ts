import {
  PracticeOwnState,
  PracticeSettings,
  TalkRefusalCode,
  TalkRequest,
  TalkRequestAction,
  TalkRequestCreate,
  TalkRequestId,
} from "@yaarian/shared";

import type { ApiClient } from "../api/client";
import { ApiError } from "../api/errors";
import { PATHS, TalkRequestList } from "../api/endpoints";

/** A practice request that has had no answer for this long is broken off and counts as no connection. */
export const PRACTICE_ANSWER_LIMIT_MS = 10_000;

/** What a failed practice request means. The HTTP status decides first, the server's word second. */
export type PracticeFailure =
  | { kind: "no_answer" }
  | { kind: "server" }
  | { kind: "refused"; word: TalkRefusalCode }
  /** Also a 409 with a word this app does not know: read the list, do not repeat. */
  | { kind: "conflict" }
  | { kind: "rate_limited" }
  | { kind: "not_found" }
  /** A success reply the app cannot use. The request may exist: read the list, never a new key, never "it failed". */
  | { kind: "unreadable" }
  | { kind: "failed" };

export function practiceFailure(error: unknown): PracticeFailure {
  if (!(error instanceof ApiError)) return { kind: "failed" };
  const { status, code } = error;
  if (status === 0) return { kind: "no_answer" };
  if (code === "invalid_response") return { kind: "unreadable" };
  if (status >= 500) return { kind: "server" };
  if (status === 404) return { kind: "not_found" };
  if (status !== 409 && status !== 429) return { kind: "failed" };
  const word = TalkRefusalCode.safeParse(code);
  if (word.success) return { kind: "refused", word: word.data };
  return { kind: status === 409 ? "conflict" : "rate_limited" };
}

/** My own state. `requestsOn` null: an older server said nothing about my switch, so it is unknown. */
export interface OwnReply {
  state: PracticeOwnState["state"];
  requestsOn: boolean | null;
}

const OwnReplyBody = PracticeOwnState.partial({ requestsOn: true });
const ownReply = ({ state, requestsOn }: { state: OwnReply["state"]; requestsOn?: boolean | undefined }): OwnReply =>
  ({ state, requestsOn: requestsOn ?? null });

/** The accept is not here: its reply is a call, which is read with the calls (T-041 S7 P2a). */
export interface PracticeApi {
  /** `input` is checked against the contract before anything is sent. */
  create(input: unknown): Promise<TalkRequest>;
  list(): Promise<TalkRequest[]>;
  one(requestId: string): Promise<TalkRequest>;
  act(requestId: string, action: "decline" | "cancel"): Promise<TalkRequest>;
  ownState(): Promise<OwnReply>;
  /** Whether others may ask me (S6e1). */
  setRequests(requestsOn: boolean): Promise<OwnReply>;
}

/** Runs one request and gives up on it after the limit, also when the transport ignores the abort. */
async function inTime<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new ApiError("network", 0));
    }, PRACTICE_ANSWER_LIMIT_MS);
  });
  try {
    return await Promise.race([run(controller.signal), tooLate]);
  } finally {
    clearTimeout(timer);
  }
}

/** A reply about another request than the one asked for counts as unreadable. */
const requestWithId = (id: string) => TalkRequest.refine((request) => request.id === id);

export function createPracticeApi(client: ApiClient): PracticeApi {
  return {
    create: async (input) => {
      const body = TalkRequestCreate.parse(input);
      // Everything of the choice that a request sends back; the key is not in it.
      const response = TalkRequest.refine(
        (made) => made.recipient === body.to && made.language === body.language && made.promptId === body.promptId,
      );
      return await inTime((signal) => client.send({ method: "POST", path: PATHS.talkRequests, body, response, signal }));
    },
    list: async () =>
      (await inTime((signal) => client.send({ method: "GET", path: PATHS.talkRequests, response: TalkRequestList, signal }))).items,
    one: async (requestId) => {
      const id = TalkRequestId.parse(requestId);
      return await inTime((signal) => client.send({ method: "GET", path: PATHS.talkRequest(id), response: requestWithId(id), signal }));
    },
    act: async (requestId, action) => {
      const body = TalkRequestAction.parse({ requestId, action });
      const path = PATHS.talkRequestAction(body.requestId);
      return await inTime((signal) => client.send({ method: "POST", path, body, response: requestWithId(body.requestId), signal }));
    },
    ownState: async () =>
      ownReply(await inTime((signal) => client.send({ method: "GET", path: PATHS.myPractice, response: OwnReplyBody, signal }))),
    setRequests: async (requestsOn) => {
      const body = PracticeSettings.parse({ requestsOn });
      const path = PATHS.myPractice;
      return ownReply(await inTime((signal) => client.send({ method: "PUT", path, body, response: OwnReplyBody, signal })));
    },
  };
}
