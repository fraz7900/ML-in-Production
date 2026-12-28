import type { PoolClient } from "pg";
import { expect, it, vi } from "vitest";

import type { Services } from "../services.js";
import { mintPrecheck } from "./mint-precheck.js";

it.each([{ rows: [] }, { rows: [{ caller: "caller", callee: "callee", known: false }] }])(
  "refuses an erased or old call in the first precheck statement (%j)", async ({ rows }) => {
    const query = vi.fn().mockResolvedValue({ rows });
    await expect(mintPrecheck({ query } as unknown as PoolClient, {} as Services, "call", "caller", "hash"))
      .rejects.toMatchObject({ status: 404 });
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0]![0]).toMatch(/AS known/);
  });
