import { describe, expect, it } from "vitest";

import { AccessRefusal, CLIENT_VERSION_HEADER, INVITATION_HEADER, InvitationCode, readInvitationCode } from "./access.js";
import { CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, RegisterRequest } from "./auth.js";
import { CallIneligibleReason } from "./calls.js";
import { TalkRefusalCode } from "./talk.js";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // pragma: allowlist secret
// Invented for the tests; it opens nothing.
const CODE = "7K3MQ9ZT0V1XB4HD";

describe("the headers and words of access (T-051)", () => {
  it("names the headers, all different from those of a registration", () => {
    expect(INVITATION_HEADER).toBe("Invitation-Code");
    expect(CLIENT_VERSION_HEADER).toBe("Client-Version");
    const names = [INVITATION_HEADER, CLIENT_VERSION_HEADER, CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER];
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(names.length);
  });

  it("has words that no other refusal uses, above all not `suspended`", () => {
    const others: readonly string[] = [...CallIneligibleReason.options, ...TalkRefusalCode.options];
    expect(others).toContain("suspended");
    for (const word of AccessRefusal.options) expect(others).not.toContain(word);
  });

  it("does not change the registration itself: the code is a header, never a field", () => {
    expect(Object.keys(RegisterRequest.shape).sort())
      .toEqual(["acceptedTermsVersion", "clientVersion", "declaredAdult", "handle", "installId"]);
  });
});

describe("an invitation code", () => {
  it("has 32 possible characters at each of its 16 places: 80 bits", () => {
    expect(ALPHABET).toHaveLength(32);
    for (const sign of ALPHABET) {
      for (let place = 0; place < 16; place += 1) {
        expect(InvitationCode.safeParse(CODE.slice(0, place) + sign + CODE.slice(place + 1)).success).toBe(true);
      }
    }
    for (let char = 0; char < 256; char += 1) {
      const sign = String.fromCharCode(char);
      expect(InvitationCode.safeParse(CODE.slice(1) + sign).success).toBe(ALPHABET.includes(sign));
    }
  });

  it("is refused in any other length or form in the header", () => {
    const wrong = ["", CODE.slice(1), `${CODE}7`, ` ${CODE}`, `${CODE}\n`, CODE.toLowerCase(), "7K3M-Q9ZT-0V1X-B4HD"];
    for (const candidate of wrong) expect(InvitationCode.safeParse(candidate).success).toBe(false);
  });
});

describe("what a person types as a code", () => {
  it("is read with hyphens, spaces, small letters, line ends and the dashes of a phone's keyboard", () => {
    const typed = [CODE, "7K3M-Q9ZT-0V1X-B4HD", "7k3m q9zt 0v1x b4hd", `  ${CODE}\n`, "7K3M\u2013Q9ZT\u20140V1X\u2011B4HD",
      "7K3M\u00a0Q9ZT 0V1X\tB4HD"];
    for (const text of typed) expect(readInvitationCode(text)).toBe(CODE);
  });

  it("is read with every invisible mark and the minus sign, wherever a chat puts them (F-T-051-63)", () => {
    const marks = ["\u00ad", "\u061c", "\u200b", "\u200d", "\u200e", "\u200f", "\u202a", "\u202c", "\u202e", "\u2060", "\u2066", "\u2069",
      "\ufeff", "\u2212"];
    for (const mark of marks) expect(readInvitationCode(`${mark}7K3M${mark}Q9ZT-0V1X-B4HD${mark}`)).toBe(CODE);
  });

  it("is read with the look-alikes that the alphabet leaves out", () => {
    for (const text of ["7K3MQ9ZTOVIXB4HD", "7k3mq9ztovlxb4hd", "7K3MQ9ZToV1XB4HD"]) expect(readInvitationCode(text)).toBe(CODE);
  });

  it("is no code when a character is missing, too many, or not of the alphabet", () => {
    const wrong = ["", "   ", "----", CODE.slice(1), `${CODE}0`, `U${CODE.slice(1)}`, `${CODE.slice(1)}!`, `${CODE.slice(1)}\u00e9`];
    for (const text of wrong) expect(readInvitationCode(text)).toBeNull();
  });

  it("gives only what the header may carry", () => {
    const results = ["7k3m-q9zt-0v1x-b4hd", CODE].map(readInvitationCode);
    for (const code of results) expect(InvitationCode.safeParse(code).success).toBe(true);
  });
});
