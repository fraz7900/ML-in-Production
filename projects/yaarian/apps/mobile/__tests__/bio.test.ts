import { BIO_MAX_LENGTH } from "@yaarian/shared";

import { ApiClient } from "../src/api/client";
import type { Catalog } from "../src/catalog";
import {
  BIO_FIELD_HINT,
  BIO_FIELD_LABEL,
  BIO_PROBLEM_TEXT,
  EMPTY_PROFILE_DRAFT,
  bioCountText,
  buildProfileUpdate,
  draftFromProfile,
  validateBioDraft,
} from "../src/viewmodel/profileSetup";
import { FRIEND, TOKEN, jsonResponse } from "../test-support/fixtures";

const OTHER = "acct_FFFFFFFFFFFFFFFFFFFFFF";

const CATALOG: Catalog = {
  interests: ["cricket", "music", "books"],
  languages: ["ur", "en", "pa"],
};

const clientWith = (handler: (url: string, init: RequestInit) => Response) =>
  new ApiClient({
    baseUrl: "https://api.example.test",
    getToken: () => TOKEN,
    fetchImpl: (async (url: string, init: RequestInit) => handler(url, init)) as unknown as typeof fetch,
  });

describe("bio draft and validation", () => {
  it("prefills from an existing profile and defaults bio to empty", () => {
    expect(draftFromProfile({ interests: ["music"], languages: ["en"], bio: "Hello there" })).toEqual({
      interests: ["music"],
      languages: ["en"],
      bio: "Hello there",
    });
    expect(draftFromProfile({ interests: [], languages: ["ur"] })).toEqual({
      interests: [],
      languages: ["ur"],
      bio: "",
    });
  });

  it("uses the required label, hint, and counter", () => {
    expect(BIO_FIELD_LABEL).toBe("About you");
    expect(BIO_FIELD_HINT).toBe("A few words. Everybody who finds you can read this.");
    expect(bioCountText("a".repeat(43))).toBe(`43 of ${BIO_MAX_LENGTH}`);
    expect(bioCountText("")).toBe(`0 of ${BIO_MAX_LENGTH}`);
  });

  it("maps each bio problem to its single sentence", () => {
    expect(BIO_PROBLEM_TEXT).toEqual({
      too_long: "That is too long. Please make it shorter.",
      contact: "Please leave out links, addresses and phone numbers. You can share them in a chat with a friend.",
      characters: "This text has signs that cannot be shown. Please type it again.",
    });
    expect(validateBioDraft("a".repeat(BIO_MAX_LENGTH + 1))).toEqual({
      ok: false,
      problem: "too_long",
      message: BIO_PROBLEM_TEXT.too_long,
    });
    expect(validateBioDraft("reach me at https://example.com")).toEqual({
      ok: false,
      problem: "contact",
      message: BIO_PROBLEM_TEXT.contact,
    });
    expect(validateBioDraft("hi\u202Ebye")).toEqual({
      ok: false,
      problem: "characters",
      message: BIO_PROBLEM_TEXT.characters,
    });
  });

  it("tidies the bio when building the update and sends null when empty", () => {
    const base = { ...EMPTY_PROFILE_DRAFT, languages: ["en"], interests: ["music"] };
    expect(buildProfileUpdate({ ...base, bio: "  hello\n  world\t " }, CATALOG)).toEqual({
      interests: ["music"],
      languages: ["en"],
      bio: "hello world",
    });
    expect(buildProfileUpdate({ ...base, bio: "   \n  " }, CATALOG)).toEqual({
      interests: ["music"],
      languages: ["en"],
      bio: null,
    });
    expect(buildProfileUpdate({ ...base, bio: "call 5551234567" }, CATALOG)).toBeNull();
  });
});

describe("bio on server replies", () => {
  it("drops a string bio that this app's rules refuse instead of failing the card", async () => {
    const tooLong = "x".repeat(BIO_MAX_LENGTH + 10);
    const badCard = { accountId: OTHER, handle: "quiet_owl", interests: ["music"], languages: ["en"], bio: tooLong };
    const client = clientWith((url) => {
      if (url.includes("/v1/discovery")) return jsonResponse({ items: [badCard], nextCursor: null });
      return jsonResponse(badCard);
    });
    const page = await client.discover({ languages: ["en"] });
    expect(page.items).toEqual([{ accountId: OTHER, handle: "quiet_owl", interests: ["music"], languages: ["en"] }]);
    expect("bio" in page.items[0]!).toBe(false);
    await expect(client.getProfile(OTHER)).resolves.toEqual({
      accountId: OTHER,
      handle: "quiet_owl",
      interests: ["music"],
      languages: ["en"],
    });
  });

  it("still refuses a non-string bio", async () => {
    const client = clientWith(() =>
      jsonResponse({ accountId: FRIEND, handle: "calm_fox", interests: ["music"], languages: ["en"], bio: 42 }),
    );
    await expect(client.getProfile(FRIEND)).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("sends tidy bio or null in PUT /v1/me/profile", async () => {
    const sent: unknown[] = [];
    const client = clientWith((_url, init) => {
      sent.push(JSON.parse(init.body as string));
      return jsonResponse({ accountId: FRIEND, handle: "me_here", interests: ["music"], languages: ["en"] });
    });
    await client.saveMyProfile({ interests: ["music"], languages: ["en"], bio: "hello world" });
    await client.saveMyProfile({ interests: ["music"], languages: ["en"], bio: null });
    expect(sent).toEqual([
      { interests: ["music"], languages: ["en"], bio: "hello world" },
      { interests: ["music"], languages: ["en"], bio: null },
    ]);
  });
});
