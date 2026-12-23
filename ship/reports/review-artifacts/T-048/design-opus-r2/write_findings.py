"""Writes data/t048-design-opus-r2.json in the form of the first check."""
import json
import pathlib

OUT = pathlib.Path(__file__).resolve().parent.parent / "t048-design-opus-r2.json"
FILE = "ship/reports/review-artifacts/T-048/design.md"


def finding(number: int, severity: str, line: int, title: str, evidence: str, test: str) -> dict:
    return {"id": f"F-T-048-{number}", "severity": severity, "class": "new", "status": "open", "file": FILE, "line": line,
            "title": title, "evidence": evidence, "test": test, "decision": None}


FINDINGS = [
    finding(91, "MAJOR", 91, "Deleting the closed account after 30 days also deletes the late blocks, so the blocked person can reach the blocker again",
            "[missing context] Harm: the harassment for which S4 is kept comes back by itself after a month; it also breaks 'blocks carry over' (D-349). "
            "Steps: (1) H harasses W in a chat and closes the account; it lives on as S. (2) W blocks the closed account from the open chat. By 4.2 only (W, closed account) is stored, "
            "and it counts only through the row of the closed account (status, line_id). (3) 30 days later the deletion task removes that row (3.5, D-350). blocks.target refers to accounts, so the block must go with it. "
            "(4) S finds W in discovery again and can send a request, which now arrives. W is not told. Run (probes.sql, P2): the plain DELETE fails on blocks_target_fkey; after the blocks are removed, "
            "'line-blocked' changes from true to false. Copied blocks (4.1) are not affected. Side effect of the same deletion: the old handle becomes free after 30 days, although 3.4 keeps it so that no stranger can pass as the old friend. "
            "S4 can be built as written; the hole opens with the deletion task, which has only this design to go by.",
            "Settling sentence for 3.5: 'As long as the line has a living account, deletion empties a closed account (handle, profile, chats, requests) but keeps its bare row (id, line_id, closed) and the blocks on it; "
            "the row goes when the whole line is deleted.' Say in the same place whether the old handle is freed. Test for the deletion task: late block, deletion after 30 days, S still does not find the blocker."),
    finding(92, "MAJOR", 120, "With a second account a blocked harasser can pick out the new account of the person who blocked them; the design says that they cannot",
            "[ordinary mistake] Harm: somebody who blocked X and closed the account to get away is found again under the new handle. Steps: (1) V blocks X. X also has an account Y on another phone. "
            "X compares the two discovery lists from time to time and knows who is only in Y's list. (2) V closes the account and becomes N; (V, X) is copied as (N, X). "
            "(3) In Y's list V is gone and N is there; in X's list N is missing. An ordinary new stranger is in both lists. (4) N has never met X, so a new account that already blocks X is almost certainly V. X writes to N from Y. "
            "Run (probes.sql, P1): before the closing only 'older_blocker' and 'v_old' are missing for X, afterwards 'older_blocker' and 'v_new'; the new stranger is not. "
            "The design names the leak but says 'without knowing which is which', which is false for anybody who looked before. Without the copy N would be one stranger among many, so here the copy itself points at the person it protects. "
            "The same works for a stalker who blocked V himself. Neither D-349/D-350 nor the list of what the user is told (line 122) mentions it.",
            "I would keep the two-way copies: they protect against everybody with one account, and the other way (N visible to X, X's requests held) shows N to X in ordinary browsing. "
            "Settling sentence for 4.3: 'Somebody with a second account who compares the lists before and after can recognise the new account of a person who blocked them, or whom they blocked. We accept this; the user has been told.' "
            "Plus a logged decision that names it (an accepted limitation needs one). S3a can be built meanwhile, because the recommended answer changes no code."),
    finding(93, "MAJOR", 136, "Nobody is told that deleting the app loses the account on Android",
            "[missing context] Harm: a person loses the account with friends and chats for good, without a warning. Steps: (1) At registration the person reads 'If you sign out or lose the phone, you can't get back in'. "
            "(2) The app misbehaves or the phone is full, and they delete and reinstall it, the most usual remedy. (3) On Android the key and the install id are gone (sessionStore.ts keeps both in the secure store, allowBackup is false; the design says so itself in line 122). "
            "(4) The app offers a registration. The server sees a new phone: no question, no way back, and the old profile stays visible to strangers for up to a year, with nobody who can take it down (section 5: no sign-out was heard). "
            "The sign-out text even advises 'If you only want a break, just close the app', but nothing says 'do not delete it'. The first check rightly objected to 'delete the app ... no way back' as untrue on an iPhone; the new text then dropped the point altogether.",
            "Settling sentence for the first row of section 6: 'Only this phone can open your account. If you sign out, delete the app or lose the phone, you may not get back in, and we can't help you with that yet.' "
            "'May' is true on both systems. Add to the sign-out text: 'just close the app, don't delete it'."),
    finding(94, "MINOR", 170, "S3a cannot pass its own test without the handle rule that is planned for S3b",
            "[ordinary mistake] Line 180 says that backend.test.ts:2077 becomes 201 in S3a. That test repeats the SAME handle ('grove_tulip'). A closed account keeps its handle and only S3b lets the same phone take it again, "
            "so in S3a the insert conflicts, everything rolls back and the answer is 409. Run (probes.sql, P3): the insert returns no row. It is also the main case behind 'never used': the reply was lost and the person taps again with the same handle. "
            "Test (4) of S3a passes with another handle and hides this. Also: S3a holds the transaction, accountUsed, the copies, a lock-sites rule and twelve groups of tests with races; 400 lines is the limit of PROJECT.md, and I expect more.",
            "Settling sentence for section 9: 'Taking the line's own handle again belongs to S3a; S3b is only the limit of three.' S3a test (4): the same handle, 201. If S3a grows past 400 lines, split off the copies (4.1) as the next PR; nothing reaches testers in between."),
    finding(95, "MINOR", 85, "Requests that the closed account had received stay 'pending' and cannot be cancelled, and that tells a closing from a block",
            "[ordinary mistake] (1) A sends O a request, O closes. A's list shows it as pending for up to 14 days, with the name 'Someone' after the next start. Cancel answers 404, because the action asks for two active accounts (friends.ts:210-213). Run (probes.sql, P4). "
            "(2) After a block the same request reads 'declined' at once (cancelRequests). So 'pending with a profile that gives 404' means closed or suspended and 'declined' means blocked, "
            "although 3.5 says that people must not learn that an account was closed, and that a closing looks like a block. Suspensions have this today; closings make it ordinary.",
            "Settling sentence for 3.4 step 9: 'O's pending requests: sent ones become cancelled, received ones become declined, as after a block by O.' The same for held requests, so 4.2 stays equal. S3a test: the sender sees 'declined', the same as after a block."),
    finding(96, "MINOR", 125, "Friends and people with a pending request can see from discovery that somebody has signed out",
            "[ordinary mistake] The exception for friends and pending requests is written 'for the profile' only. Discovery on main also lists friends (profiles.ts:71-77 leaves out nobody but the viewer and blocks). "
            "So when S signs out, a friend, or X with a pending request, still opens the profile, but S is missing from discovery. No other state looks like this: it says 'signed out for good', and roughly when. The design wants a sign-out to stay unnoticed by friends. "
            "The S6 test looks only at name and chat. Second gap: a request that S sent before the sign-out stays pending. If the other person accepts it, they become friends with an account that nobody can open.",
            "Settling sentence for section 5: 'Discovery and profile use the same condition, with the same exceptions.' S6 test: a friend's discovery is the same before and after the sign-out. "
            "For the second gap one sentence is enough: either it is accepted, or the accept answers 404 when the sender has no valid sign-in."),
    finding(97, "MINOR", 116, "'Held in the same way' is not enough for talk requests: X would notice that a held one does not close when S starts a call",
            "[missing context] A condition for T-041 S5/S6, buildable, but more exact than line 116. When S accepts another talk request, all of S's other pending ones are closed at once (practice-calls-design.md 4.2 and 5.1; status 'withdrawn_call' in 026). "
            "If a held one is left out because S must not see it, X's stays open while S talks to X's second account; an ordinary one would close. The same goes for withdrawals by staff and by the switch, and for 'not_available' (S busy, restricted, without confirmed email). "
            "Also missing: talk_requests has no 'held' column (026), the file planned in S4 changes friend_requests only; a talk request to an account without a valid sign-in is not mentioned; "
            "and the T-041 design plans its own exclusive helper lockAccountExclusive, which the lock-sites rule of 3.4 (only lockAccountForStatus) would refuse.",
            "Settling sentence for 4.2: 'A held talk request passes the same checks and the same changes of state as any other. Only what reaches the recipient is left out: event, push, list, answer, and any count that the recipient can notice.' "
            "And: 'T-041 S6 adds the column held and the sign-in condition; T-041 S5 uses lockAccountForStatus.' Test: S accepts a request of another person; X's held one reads 'closed' at the same moment as an ordinary one."),
    finding(98, "MINOR", 182, "The S4 tests would not find a held request that leaks at a later change of state",
            "[ordinary mistake] Test (3) covers sending, cancelling and running out. The recipient is told in six places, all through requestUpdated: the sweep, the clean-up at the next request, the block (cancelRequests, which also runs when S blocks X), the late expiry in an action (twice) and the action itself. "
            "Each needs its own check. Two more traps: the list has LIMIT 200, so filtering in JavaScript after the query shortens S's list; and a held row must stay hidden for good, also as 'expired' or 'cancelled'. "
            "After a rollback to a server without S4, held requests become visible to S, together with X's profile.",
            "Settling sentence for S4: 'For every change of state of a held request: X gets the same event as with an ordinary one, S gets none and never sees the row, whatever its status; the filter is in the SQL.' "
            "README: before a rollback past S4, set pending held requests to expired."),
    finding(99, "MINOR", 144, "Three more texts are not quite true",
            "[ordinary mistake] (1) 'Too many new accounts or tries on this phone. Please try again later.' is shown for the limit of a minute and for the limit of 30 days. Somebody who signs out of the third account cannot come back for up to 30 days, "
            "and neither this text nor the sign-out text says so. (2) 'People who aren't your friends will no longer see your profile': people with a pending request still see it (section 5). "
            "(3) SESSION_ENDED_TEXT says 'You can make a new account' also to a suspended or banned person, who then reads 'You can't make a new account on this phone'. It gives away nothing that the 403 does not, but it is false; it belongs to the condition of F-T-033-207. "
            "Checked and fine: no text gives away a block, and the question, the storage texts and the unconfirmed sign-out are true and understandable.",
            "(1) 'Too many new accounts or tries on this phone. Wait a few minutes. If that doesn't help, it can take up to 30 days.' (2) 'Most people will no longer see your profile. Your friends, and people with an open friend request, still can.' "
            "(3) 'You may be able to make a new account.'"),
    finding(100, "MINOR", 156, "Question 2 promises more than a changing key can do, and question 1 leaves out who keeps the risk",
            "[ordinary mistake] Question 2 asks about a changing key 'so that a copied one stops working'. It works only if the owner renews first. If the holder of the copy renews first, they get the new key and the OWNER is signed out; "
            "without recovery the owner has then lost the account. So (a) is right, but because recovery gives the account back, not because the copy stops. (b) names only an accident during the change, not this. "
            "Question 1 (a) does not say that people without a confirmed email keep today's risk without an end, nor that the holder of a copy could confirm an email of their own on such an account. D-352 repeats the question in shorter words, with the same gaps.",
            "Settling sentence for question 2: 'Whoever renews first keeps the account; the other one is signed out and notices. Without recovery that can be the owner.' For question 1 (a): 'Without an email a copied key keeps working for as long as it is used.' "
            "Put both into D-352 as a new entry before the user answers. For section 8: confirming the first email on an account must not be enough to take it over with a copied key."),
]

SUMMARY = (
    "Second fresh Opus check of the T-048 design, revision 2. Verdict: FAIL on the text (3 MAJOR, 7 MINOR); one or two sentences settle each, no new architecture. "
    "F-T-048-1 is settled: a used account closes only for a request that names it. F-T-048-4 is settled for friend requests with one account; F-T-048-91 limits it to 30 days once deletion exists. "
    "F-T-048-5, 12 and 15 are settled in part (see 93, 96, 97, 99); the rest are settled in the text. The keyed value holds: it cannot be guessed, tells a stranger nothing and cannot be mixed up with a cursor. "
    "Start: S3a after 94 and 95 are in its brief; S3b after S3a; S4 after 98 is in its brief; S6 after 96; S5a after 93 and 99; S5b after S0, S3a and S5a. 91 must be in the design before the deletion task, 92 needs a logged decision, 100 belongs in D-352 before the user answers. "
    "Run on Postgres 16.16 with the real migrations 001-029 in one transaction that was rolled back: data/t048-opus-r2/.")

OUT.write_text(json.dumps({"summary": SUMMARY, "findings": FINDINGS}, ensure_ascii=False, indent=2) + "\n")
print(OUT, [(f["id"], f["severity"]) for f in FINDINGS])
