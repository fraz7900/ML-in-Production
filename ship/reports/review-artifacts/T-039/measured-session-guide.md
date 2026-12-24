# The measured call with two phones

**Do this only after the first try by ear went well,** and after the orchestrator has told you to start.

**What you do:** one long call of a little over five minutes, then one short call that ends with Block. Exactly two calls that somebody answers. It takes about 15 minutes.

## Four rules
1. Nothing else uses the two phones while they are connected: no other phone program, no second test.
2. The computer stays awake. Do not close the laptop, and do not let it go to sleep.
3. While a Block is still waiting, nobody rings and nobody blocks again.
4. If anything looks odd, press **Ctrl-C once** in the Linux window, wait until you can type again, and start again from the top. That costs nothing.

## Before
- Connect the phones as in part 1 of the guide "The first try with two phones, by ear". After a restart of the computer the two `usbipd attach` windows are needed again.
- Bluetooth off, no headset, volume up, both phones charged and unlocked. Sit so that you do not hear each other through the air.

## Start
In the Linux window, these two lines:
```bash
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-s4-3-computer/projects/yaarian
npx tsx scripts/phone-call-test.ts --proof b --apk /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/projects/yaarian/data/yaarian-debug.apk
```
Wait for **"Ready. Now tap Start on both phones."** (about 20 seconds; longer if the app has to be installed). Then tap **Start** on both phones. Allow the microphone if a phone asks.

**Until you are finished:** both cables stay in, both phones stay on the call screen. Do not press Back or Home, do not lock a phone, do not touch the speaker button or the sound settings. Hold the phone to your ear.

## The long call
1. Wait until BOTH phones say **Ready**. Phone A taps **Call**, phone B taps **Accept**.
   If nobody answers in time, tap **Call again**. A ring that nobody answered does not count as a call.
2. When you hear each other, and before the clock on the phone shows 1:00, **each of you taps "I hear the other side"**.
3. Keep talking in turns. Do not stay silent for long.
4. **At 4:00 the phone asks you to tap once more. Do not tap yet: wait until the clock shows 4:30.** You can tap only once more, and too early does not count. Then **each of you taps "I hear the other side"**, while the other one is speaking.
5. Between **5:10 and 5:25** on the clock, **phone A only** taps **End call**. Phone B taps nothing to end.
6. **Is it silent on both phones?** Write it down. If one phone still shows the clock or "Waiting…", tap **End call** there at once. Tap **Close** on both. Then **wait 15 seconds**.

## The call with Block
1. Wait until both say **Ready**. A taps **Call again**, B taps **Accept**.
2. Talk for about half a minute.
3. **Phone B only** taps **Block**. "Blocking…" can take up to 30 seconds: wait. **Is it silent on both phones?** Write it down. Tap **Close** on both.
4. Do not touch anything. Wait for the line on the computer: **"The recording is complete. Press Ctrl-C."**
   - "Not complete" can stand there for a short time. Leave the cables in.
   - If "Not complete" is still there after one minute, or if no line has come after one minute, press Ctrl-C anyway and write down which of the two it was.
5. Press **Ctrl-C once**. A long list appears. **You do not need to read it.** "not measured yet" and "overall: …" are normal; other people judge the result.
6. Wait until you can type again. Then you may unplug the phones.

## Please send the orchestrator
- the name of the file in the line "Give the orchestrator the file …" (only the name; the file stays on this computer)
- who heard whom, and how clearly
- whether it was silent after End and after Block
- every sentence that you did not expect

## If something goes wrong
| You see | You do |
|---|---|
| "This attempt does not count", or "has lost its port mappings" | Ctrl-C, then start again from the top |
| "no line of the app has come" | If you had not tapped Start yet, tap it and go on. If you had: Ctrl-C and start again |
| A call drops, or there was a third answered call | Ctrl-C and start again |
| "We don't know whether the block arrived…" | If the other phone still shows a call, tap End call there, then Close. Wait. If the sentence stays: Ctrl-C and start again; this attempt does not count |
| "Check the cable…" on a phone | Check both cables and that the command is still running, and wait 20 seconds. If the sentence is still there: Ctrl-C and start again |
| The Linux window was closed or froze | Close the app on both phones, open a new Linux window, type the `cd` line and then `npx tsx scripts/phone-call-test.ts --stop`. Do what it says, then start again from the top |
| A red screen | Take a photo of it |

Do not send names, phone numbers, or the files in the `data` folder.
