import { MAX_INTERESTS, MAX_LANGUAGES } from "@yaarian/shared";

import { ApiClient } from "../src/api/client";
import { Catalog, ProfileUpdate } from "../src/catalog";
import {
  EMPTY_PROFILE_DRAFT,
  buildProfileUpdate,
  toggleDraftInterest,
  toggleDraftLanguage,
} from "../src/viewmodel/profileSetup";
import { FRIEND, TOKEN, jsonResponse } from "../test-support/fixtures";

const CATALOG: Catalog = {
  interests: ["cricket", "cooking", "travel", "music", "movies", "books", "football", "poetry", "chess", "hiking", "art"],
  languages: ["ur", "en", "pa", "hi", "bn", "ps"],
};

describe("catalog parsing", () => {
  it("accepts a well-formed catalog", () => {
    expect(Catalog.safeParse(CATALOG).success).toBe(true);
  });

  it("is strict: unknown keys, bad slugs and bad language codes are rejected", () => {
    expect(Catalog.safeParse({ ...CATALOG, extra: [] }).success).toBe(false);
    expect(Catalog.safeParse({ ...CATALOG, interests: ["Call Me 555"] }).success).toBe(false);
    expect(Catalog.safeParse({ ...CATALOG, languages: ["urdu"] }).success).toBe(false);
    expect(Catalog.safeParse({ interests: [] }).success).toBe(false);
  });

  it("the client rejects a catalog response that fails the schema, without needing a session", async () => {
    const fetchImpl = (async () => jsonResponse({ ...CATALOG, languages: ["urdu"] })) as unknown as typeof fetch;
    const client = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => null, fetchImpl });
    await expect(client.getCatalog()).rejects.toMatchObject({ code: "invalid_response" });
    const ok = new ApiClient({
      baseUrl: "https://api.example.test",
      getToken: () => null,
      fetchImpl: (async () => jsonResponse(CATALOG)) as unknown as typeof fetch,
    });
    await expect(ok.getCatalog()).resolves.toEqual(CATALOG);
    expect(TOKEN).toBeDefined();
  });
});

describe("profile setup logic", () => {
  it("requires at least one language", () => {
    expect(buildProfileUpdate(EMPTY_PROFILE_DRAFT, CATALOG)).toBeNull();
    const interestsOnly = toggleDraftInterest(EMPTY_PROFILE_DRAFT, "cricket", CATALOG);
    expect(buildProfileUpdate(interestsOnly, CATALOG)).toBeNull();
    const withLanguage = toggleDraftLanguage(interestsOnly, "ur", CATALOG);
    expect(buildProfileUpdate(withLanguage, CATALOG)).toEqual({ interests: ["cricket"], languages: ["ur"] });
  });

  it("cannot pick anything outside the catalog", () => {
    const draft = toggleDraftInterest(toggleDraftLanguage(EMPTY_PROFILE_DRAFT, "fr", CATALOG), "dm-me-on-telegram", CATALOG);
    expect(draft).toEqual(EMPTY_PROFILE_DRAFT);
    const forged = { interests: ["dm-me-on-telegram"], languages: ["ur"] };
    expect(buildProfileUpdate(forged, CATALOG)).toBeNull();
    expect(buildProfileUpdate({ interests: [], languages: ["fr"] }, CATALOG)).toBeNull();
  });

  it("stops at the language and interest limits and lets a pick be undone", () => {
    const languages = CATALOG.languages.reduce((draft, code) => toggleDraftLanguage(draft, code, CATALOG), EMPTY_PROFILE_DRAFT);
    expect(languages.languages).toHaveLength(MAX_LANGUAGES);
    const interests = CATALOG.interests.reduce((draft, slug) => toggleDraftInterest(draft, slug, CATALOG), EMPTY_PROFILE_DRAFT);
    expect(interests.interests).toHaveLength(MAX_INTERESTS);
    expect(toggleDraftInterest(interests, "cricket", CATALOG).interests).not.toContain("cricket");
  });

  it("builds a body the strict ProfileUpdate schema accepts, and the client sends only that", async () => {
    const draft = toggleDraftLanguage(toggleDraftInterest(EMPTY_PROFILE_DRAFT, "chess", CATALOG), "en", CATALOG);
    const body = buildProfileUpdate(draft, CATALOG);
    expect(ProfileUpdate.safeParse(body).success).toBe(true);
    const sent: unknown[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(init.body as string));
      return jsonResponse({ accountId: FRIEND, handle: "chai_lover", interests: ["chess"], languages: ["en"] });
    }) as unknown as typeof fetch;
    const client = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
    await client.saveMyProfile(body);
    expect(sent).toEqual([{ interests: ["chess"], languages: ["en"] }]);
    await expect(client.saveMyProfile({ interests: [], languages: [] })).rejects.toThrow();
    expect(sent).toHaveLength(1);
  });
});
