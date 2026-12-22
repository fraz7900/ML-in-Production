# Question 3 for the human (PR #169, Opus round 2 at 2ffeb332)

**Do not send yet.** Option (a) is not true for the design at this head: the reply to an earlier turn-on can erase the stored
turn-off (F-T-028-2121), and a "not found" reply deletes it (F-T-028-2123). Once both are corrected, the text below is true.

## Final wording

**If the app is closed before a change to the "Calls with this friend" switch reaches the server, what should happen at the next start?**
Until a turn-off reaches the server, that friend can still call. The plan you accepted on 20 December (D-143) resends both kinds of change.
- **(a) RECOMMENDED:** Send an unfinished turn-off again as soon as the app is started and online. Do not resend an unfinished
  turn-on: show the server's value and let the user tap again. The app never turns calls on from an old tap. This changes the accepted plan.
- **(b)** Resend both. Nothing has to be tapped again, but calls may be turned on by a tap from days ago.
- **(c)** Resend neither. Simplest, but a turn-off is lost whenever the app closes too early, and calls stay allowed.

Even with (a) or (b), a turn-off can be lost if, before it reaches the server, the user signs out, the session ends (it lasts 30 days),
the phone could not save it and the app is closed, the saved copy is damaged, or the server rejects it as invalid.
While the app is running, it tells the user when a turn-off could not be saved or delivered. After a damaged copy it can only show the server's value.
