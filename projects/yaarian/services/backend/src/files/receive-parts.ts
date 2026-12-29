// T-056: the parts of taking a file in that need no server, for the receiver of uploads: the places, and the body read
// at the least speed.
import type { Readable } from "node:stream";
import { finished } from "node:stream";

import { HttpError } from "../http.js";

export const UPLOAD_TIMES = Object.freeze({
  stageMs: 5_000, // for everything before the body
  sumMs: 10_000, // how old the sum of the store may be
  graceMs: 3_000, // before the speed counts
  tickMs: 1_000,
  bytesPerSecond: 20_000, // the least a body may come with
  cutMs: 1_000, // from the answer of a refusal to the cut
  totalMs: 45_000, // from the stage to the end of the answer
});
export type UploadTimes = Record<keyof typeof UPLOAD_TIMES, number>;

export interface Lease { readonly held: boolean; release(): void }

/** One place for a person and `max` for the server. A lease is freed once, whoever asks and however often. */
export function createPlaces(max = 4) {
  const holders = new Set<string>();
  return {
    get taken() { return holders.size; },
    take(owner: string): Lease | undefined {
      if (holders.has(owner) || holders.size >= max) return undefined;
      holders.add(owner);
      let held = true;
      return {
        get held() { return held; },
        release() {
          if (!held) return;
          held = false;
          holders.delete(owner);
        },
      };
    },
  };
}

/** The body into memory, at the least speed or faster. What had come before is read, and so counted, like the rest.
 * Refuses with 408 when too slow, with 400 when the body ends before its end. */
export function readBody(payload: Readable, times: UploadTimes): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let got = 0, ticks = 0;
    const collect = (chunk: Buffer) => {
      chunks.push(chunk);
      got += chunk.length;
    };
    const end = () => {
      clearInterval(timer);
      payload.off("data", collect);
      stopWaiting();
    };
    const timer = setInterval(() => {
      const counted = ++ticks * times.tickMs - times.graceMs;
      if (counted < 0 || got > times.bytesPerSecond * counted / 1_000) return;
      end();
      chunks.length = 0; // the stream flows on, and what still comes is kept by nobody
      reject(new HttpError(408, "bad_request"));
    }, times.tickMs);
    payload.on("data", collect);
    // Also for a phone that had left before the reading began.
    const stopWaiting = finished(payload, (error) => {
      end();
      if (error) reject(new HttpError(400, "bad_request"));
      else resolve(Buffer.concat(chunks));
    });
  });
}
