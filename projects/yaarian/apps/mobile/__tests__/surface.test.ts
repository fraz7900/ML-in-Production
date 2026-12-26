import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { INTRO_PROMPTS } from "@yaarian/shared";

import { DISCOVERY_LABELS } from "../src/viewmodel/labels";

const FORBIDDEN_SURFACE_WORDS = /random|roulette|shuffle|next ?person|talk now|match(?:ing|maker)?|queue/i;
import {
  appendPage,
  canBrowse,
  discoveryQuery,
  EMPTY_DISCOVERY,
  EMPTY_FILTERS,
  introChoices,
  toggleInterest,
  toggleLanguage,
} from "../src/viewmodel/discovery";
import { FRIEND } from "../test-support/fixtures";
import type { Catalog } from "../src/catalog";

const CATALOG: Catalog = { interests: ["cricket", "cooking"], languages: ["ur", "en"] };

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "node_modules") return [];
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("discovery surface", () => {
  it("has no control named random, shuffle, next person, match or talk now", () => {
    for (const label of Object.values(DISCOVERY_LABELS)) expect(label).not.toMatch(FORBIDDEN_SURFACE_WORDS);
  });

  it("keeps those words out of every product source file", () => {
    const forbidden = /random|roulette|shuffle|next ?person|talk now/i;
    // Allowed: the entropy helper that mints the install id (a UUID, not a product surface).
    const allowlist = ["installId.ts"];
    // Allowed too: this one line of this one file. The waiting times between phones that lost the server are spread by
    // chance (F-T-048-442); nothing a person sees or chooses depends on it, so it pairs nobody with anybody.
    const allowedLine = { file: "src/chance.ts", line: "export const chance = (): number => Math.random();" };
    const read = (file: string) => {
      const source = readFileSync(file, "utf8");
      return file.endsWith(allowedLine.file) ? source.replace(allowedLine.line, "") : source;
    };
    const files = sourceFiles(join(__dirname, "../src")).concat(join(__dirname, "../App.tsx"));
    const offenders = files.filter((file) => !allowlist.some((name) => file.endsWith(name)) && forbidden.test(read(file)));
    expect(offenders).toEqual([]);
  });

  it("needs at least one filter before browsing", () => {
    expect(canBrowse(EMPTY_FILTERS)).toBe(false);
    expect(discoveryQuery(EMPTY_FILTERS)).toBeNull();
    const filters = toggleLanguage(toggleInterest(EMPTY_FILTERS, "cricket", CATALOG), "ur", CATALOG);
    expect(discoveryQuery(filters, "cur_1")).toEqual({ interests: ["cricket"], languages: ["ur"], cursor: "cur_1" });
    expect(toggleInterest(filters, "cricket", CATALOG).interests).toEqual([]);
    expect(toggleInterest(EMPTY_FILTERS, "dm-me-on-telegram", CATALOG).interests).toEqual([]);
  });

  it("pages in server order without duplicates", () => {
    const card = { accountId: FRIEND, handle: "chai_lover", interests: [], languages: ["ur"] };
    const first = appendPage(EMPTY_DISCOVERY, { items: [card], nextCursor: "next_1" });
    const again = appendPage(first, { items: [card], nextCursor: null });
    expect(again.items).toHaveLength(1);
    expect(again.nextCursor).toBeNull();
  });
});

describe("friend request intro chooser", () => {
  it("offers placeholder prompts only with the user's own languages and interests", () => {
    const choices = introChoices({ languages: ["ur"], interests: ["cricket"] });
    const labels = choices.map((choice) => choice.label);
    expect(labels).toContain("Want to practise Urdu together?");
    expect(labels).toContain("We share an interest in Cricket");
    expect(labels.some((label) => label.includes(" pa "))).toBe(false);
    expect(labels.every((label) => !label.includes("{"))).toBe(true);
  });

  it("falls back to the placeholder-free prompts when the profile is unknown", () => {
    const choices = introChoices(null);
    const fixed = Object.values(INTRO_PROMPTS).filter((p) => p.placeholder === null).length;
    expect(choices).toHaveLength(fixed);
  });
});
