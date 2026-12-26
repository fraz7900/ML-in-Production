import { FriendRequest, FriendshipOpener, INTRO_PROMPTS } from "file:///home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/projects/yaarian/packages/shared/dist/index.js";
function openerOf(row               )                                {
  if (row.opener_asked_by === null) return {};
  const opener = FriendshipOpener.safeParse({ askedBy: row.opener_asked_by, introPromptId: row.opener_prompt_id,
    ...row.opener_language !== null && { introLanguage: row.opener_language },
    ...row.opener_interest !== null && { introInterest: row.opener_interest } });
  return opener.success ? { opener: opener.data } : {};
}
export function requestView(row            )                {
  return FriendRequest.parse({
    id: row.id, from: row.sender, to: row.recipient, introPromptId: row.intro_prompt_id,
    ...(row.intro_language === null ? {} : { introLanguage: row.intro_language }),
    ...(row.intro_interest === null ? {} : { introInterest: row.intro_interest }),
    status: row.status, createdAt: row.created_at.toISOString(), expiresAt: row.expires_at.toISOString(),
  });
}

export { openerOf };
