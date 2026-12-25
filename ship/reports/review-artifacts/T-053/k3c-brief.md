# T-053 K3c: invitation codes from the staff command, and a lost phone

Without a command nobody can make an invitation code, and the gate stays on (D-509). And whoever loses the phone cannot get back into the account (recovery by email comes later, T-050): the person asks us, the old account is closed, and a code that is LINKED to it lets them begin anew, with the blocks that others had placed (tried in the joint check, J8: with a plain new code a blocked person reaches those who had blocked them).

**Read:** `auth/invitations.ts`, `auth/replace.ts` (the claim, `carryOver`, lines), `auth/close-account.ts` (the row of the staff command: `heldCall: "wait"`, no lock budget), `staff/*.ts`, migration 036, `lock-sites.ts`; D-498, D-502, D-509 in `ship/decisions.md`.
**Two slices, two branches,** after K3b2; the base is in my message.

## K3c1: `agent/T-053-k3c1-linked-codes` (server functions, CRITICAL `auth/**`)
1. **Migration `039_linked_invitations.sql`:** a code may name one closed account. It goes with the code (D-502: a used code is deleted), so nothing leads from a code to an account afterwards, except the line that both accounts then share, as after every replacement.
2. **`makeInvitation(db, staff, { days, after })`:** `after` is an account id or `nobody` (named, no default). Only a CLOSED account whose line has no living one can be named; suspended or banned: refused (`barred`), living: refused (`still_living`). One log line `invite`, without the account and without the code. The code itself is given back once, after the COMMIT.
3. **A registration with a linked code** joins the old line and takes over what `carryOver` takes: blocks both ways and call restrictions; the limit of used accounts goes on counting; friends and chats do not come back. The phone need not be the old one. The old account closed for good, deleted by the person or closed by us: the same. Between the making and the use somebody blocks the old account: that block holds too (read at the use). The person learns nothing of it; the answers are those of an ordinary registration.
4. **`closeForPerson(services, staff, accountId)`:** closes a living account at its owner's wish with the shared function, its log line in the same transaction, and a row of 038, because contents are erased as after a deletion. Suspended or banned: refused; that is not for this way. To others it looks as after a block, by what and by when, also from another process (as K2b).

## K3c2: `agent/T-053-k3c2-codes-in-the-command` (the terminal)
1. Menu: "Make an invitation code", "Somebody lost their phone".
2. **An invitation code:** first the question "Did this person have an account before?"; with yes on to the lost phone. Valid 14 days (shown). The code is shown once, in groups of four, with "Write it down or send it now. It is not shown again."
3. **A lost phone:** the handle is typed (exact, no search, no list of similar names); one screen shows what helps to be sure whom it is about without telling private things: handle, account since, last sign-in as a day; then a sentence: "Only go on if you know this person and they asked you themselves." What it does and does not bring back. Confirmed by typing `close`. Then the linked code.
4. Everything as in K3b: safe text, no raw error, `unsure` is read again, no code on a screen after it was left, none in a log.

At most 350 lines each with tests; past 420 stop with the cut. Checks, commands and the way to finish as in `k3-brief.md`; one deliberate fault for each promise. Texts `data/pr-t053-k3c1-body.md`, `data/pr-t053-k3c2-body.md`. Open cases: collect while reading, then stop once with options and your recommendation.
