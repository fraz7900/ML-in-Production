import { describe, expect, it } from "vitest";

import { AccountId, FileId, MAX_FILE_BYTES, MessageId, newOpaqueId, UPLOAD_KEY_HEADER, UploadKey } from "./index.js";

// 16 bytes in base64url without padding, with both characters that plain base64 does not have.
const key = "aB3_-dEfGhIjKlMnOpQrSg";

describe("the shapes of small files (T-056)", () => {
  it("takes an id that the server made", () => {
    const id = newOpaqueId("fil");
    expect(id).toHaveLength(28);
    expect(FileId.parse(id)).toBe(id);
  });

  it("refuses an id of another length, with other letters or with something behind it", () => {
    for (const wrong of ["fil_", `fil_${key.slice(1)}`, `fil_${"A".repeat(65)}`, `fil_${key}\n`, `fil_${key}/x`, `Fil_${key}`, ` fil_${key}`]) {
      expect(FileId.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
    }
  });

  it("keeps a file's id apart from every other id", () => {
    expect(FileId.safeParse(newOpaqueId("msg")).success).toBe(false);
    for (const other of [MessageId, AccountId]) expect(other.safeParse(newOpaqueId("fil")).success).toBe(false);
  });

  it("takes a key of exactly 22 characters", () => {
    expect(UploadKey.parse(key)).toBe(key);
    for (const wrong of ["", key.slice(1), `${key}A`, `${key.slice(1)}=`, `${key.slice(1)}+`, `${key.slice(1)}/`,
      `${key.slice(1)} `, `${key.slice(1)}é`, `${key}\n`, ` ${key}`, [key], 22, null, undefined]) {
      expect(UploadKey.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
    }
  });

  it("takes no id for a key and no key for an id", () => {
    expect(UploadKey.safeParse(newOpaqueId("fil")).success).toBe(false);
    // The shortest id that the contract knows is still longer than a key.
    expect(FileId.safeParse(`fil_${key}`).success).toBe(true);
    expect(UploadKey.safeParse(`fil_${key}`).success).toBe(false);
    expect(FileId.safeParse(key).success).toBe(false);
  });

  it("names the header as Node gives it, in small letters", () => {
    expect(UPLOAD_KEY_HEADER).toBe("yaarian-upload-key");
  });

  it("holds a file to 400 KiB", () => {
    expect(MAX_FILE_BYTES).toBe(409_600);
  });
});
