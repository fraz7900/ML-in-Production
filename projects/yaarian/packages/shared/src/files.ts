/**
 * Small files of a person (T-056). Only the shapes every kind of file shares; no route and no feature uses them yet.
 *
 * A file goes up as the plain body of its feature's own route, with its type, its length and an upload key in headers. It
 * comes down by its id. An id says nothing about the file or its owner, and knowing one gives no right to see the file: the
 * server asks its rule each time.
 */
import { z } from "zod";

import { opaqueId } from "./common.js";

/** Made by the server with `newOpaqueId("fil")`. */
export const FileId = opaqueId("fil");
export type FileId = z.infer<typeof FileId>;

/**
 * Made by the app from 16 fresh bytes of the system's secure random source, as base64url without padding, once for each file
 * that a person sends. A retry carries the same key, so that a file whose answer was lost is not stored twice. It is no id: it
 * has no prefix, no other person ever gets it, and no reply, push or log line carries it.
 */
export const UploadKey = z.string().regex(/^[A-Za-z0-9_-]{22}$/, "must be an upload key: 22 base64url chars");
export type UploadKey = z.infer<typeof UploadKey>;

/** In small letters, as Node gives the names of headers. */
export const UPLOAD_KEY_HEADER = "yaarian-upload-key";

/** The largest file of any kind in bytes, as sent and as stored. A kind may allow less. */
export const MAX_FILE_BYTES = 409_600;
