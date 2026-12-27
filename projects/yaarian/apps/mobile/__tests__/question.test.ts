import { INTRO_PROMPTS, type Friendship } from "@yaarian/shared";

import { ApiClient } from "../src/api/client";
import { openerLine } from "../src/viewmodel/chat";
import { helloChoices, isQuestionPrompt, questionChoices, safeIntroText } from "../src/viewmodel/discovery";
import { inboxRows } from "../src/viewmodel/requests";
import { FRIEND, FRIENDSHIP, ME, TOKEN, jsonResponse, makeRequest } from "../test-support/fixtures";

const clientWith = (handler: () => Response) =>
  new ApiClient({
    baseUrl: "https://api.example.test",
    getToken: () => TOKEN,
    fetchImpl: (async () => handler()) as unknown as typeof fetch,
  });

const baseFriendship = (overrides: Partial<Friendship> = {}): Friendship => ({
  id: FRIENDSHIP,
  friend: FRIEND,
  friendHandle: "calm_fox",
  since: "2026-12-01T10:00:00.000Z",
  ...overrides,
});

describe("hello and question prompt choices", () => {
  it("lists only hellos and hides voice_later when friend calls are off", () => {
    const off = helloChoices({ languages: ["en"], interests: ["music"] }, false);
    const on = helloChoices({ languages: ["en"], interests: ["music"] }, true);
    expect(off.some((c) => c.selection.introPromptId === "voice_later")).toBe(false);
    expect(on.some((c) => c.selection.introPromptId === "voice_later")).toBe(true);
    expect(off.every((c) => INTRO_PROMPTS[c.selection.introPromptId].kind === "hello")).toBe(true);
  });

  it("lists exactly the ten questions", () => {
    const questions = questionChoices();
    const expected = Object.keys(INTRO_PROMPTS).filter((id) => INTRO_PROMPTS[id as keyof typeof INTRO_PROMPTS].kind === "question");
    expect(questions).toHaveLength(10);
    expect(questions.map((q) => q.selection.introPromptId)).toEqual(expected);
  });

  it("identifies questions safely and falls back for unknown ids", () => {
    expect(isQuestionPrompt("ask_tea")).toBe(true);
    expect(isQuestionPrompt("hi_connect")).toBe(false);
    expect(isQuestionPrompt("ask_future_v9")).toBe(false);
    expect(safeIntroText({ introPromptId: "ask_tea" })).toBe(INTRO_PROMPTS.ask_tea.text);
    expect(safeIntroText({ introPromptId: "ask_future_v9" })).toBe("Would like to connect");
  });
});

describe("unknown prompt id in friend request list reply", () => {
  it("keeps the whole list and renders unknown prompt as Would like to connect", async () => {
    const known = makeRequest({ id: "freq_AAAAAAAAAAAAAAAAAAAAAA", introPromptId: "ask_tea" });
    const unknown = { ...makeRequest({ id: "freq_BBBBBBBBBBBBBBBBBBBBBB" }), introPromptId: "ask_future_v9" };
    const client = clientWith(() => jsonResponse({ items: [known, unknown] }));
    const reply = await client.listFriendRequests();
    expect(reply.items).toHaveLength(2);
    const rows = inboxRows(reply.items, ME);
    expect(rows.incoming.map((r) => r.introText).sort()).toEqual([INTRO_PROMPTS.ask_tea.text, "Would like to connect"]);
  });

  it("still refuses a non-string introPromptId", async () => {
    const bad = { ...makeRequest(), introPromptId: 42 };
    const client = clientWith(() => jsonResponse({ items: [bad] }));
    await expect(client.listFriendRequests()).rejects.toMatchObject({ code: "invalid_response" });
  });
});

describe("chat opener line", () => {
  it("formats opener for self, for friend, or omits when absent", () => {
    expect(openerLine(baseFriendship(), ME)).toBeNull();
    expect(openerLine(baseFriendship({ opener: { askedBy: ME, introPromptId: "ask_tea" } }), ME)).toBe(
      `You asked: ${INTRO_PROMPTS.ask_tea.text}`,
    );
    expect(openerLine(baseFriendship({ opener: { askedBy: FRIEND, introPromptId: "ask_tea" } }), ME)).toBe(
      `calm_fox asked: ${INTRO_PROMPTS.ask_tea.text}`,
    );
  });
});
