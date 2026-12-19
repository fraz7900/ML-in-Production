import type { AccountId, ProfileCard } from "@yaarian/shared";

/** Shown when a handle cannot be looked up (unknown, blocked either way, or no profile yet). */
export const UNKNOWN_HANDLE = "Someone";

/**
 * Resolves account ids to handles, each id at most once (`GET /v1/profiles/:id` in the app). A failed
 * lookup falls back to a generic name and is never retried in a loop; nothing about the failure is exposed.
 */
export class HandleBook {
  private handles: Readonly<Record<string, string>> = {};
  private readonly requested = new Set<string>();

  constructor(
    private readonly lookup: (id: AccountId) => Promise<Pick<ProfileCard, "handle">>,
    private readonly onChange: () => void,
  ) {}

  request(ids: readonly AccountId[]): void {
    for (const id of ids) {
      if (this.requested.has(id)) continue;
      this.requested.add(id);
      this.lookup(id).then(
        (profile) => this.remember(id, profile.handle),
        () => this.remember(id, UNKNOWN_HANDLE),
      );
    }
  }

  get(id: AccountId): string {
    return this.handles[id] ?? UNKNOWN_HANDLE;
  }

  private remember(id: string, handle: string): void {
    this.handles = { ...this.handles, [id]: handle };
    this.onChange();
  }
}
