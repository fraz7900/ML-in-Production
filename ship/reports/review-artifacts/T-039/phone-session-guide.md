# The first try with two phones, by ear

**You can start at any time (D-446).** After a restart of the computer the two `usbipd attach` windows (part 1, step 4) are needed again. The whole test ran on this computer on 2026-12-23 with stand-ins for the phones, and it worked.

**What we want to know:** do both people hear each other, and is it silent after End and after Block? It is not a measurement, and calls stay off for users.

## Part 1: connect the phones (once)
1. On each phone, turn on the developer options and **USB debugging**. Plug both phones into this computer.
2. On Windows, open **PowerShell** and type `usbipd list`. Note the number of each phone in the first column (BUSID), for example `2-3`.
3. Open PowerShell **as administrator**. Once for each phone, with its own number: `usbipd bind --busid 2-3`. Close this window.
4. Open two normal PowerShell windows, one for each phone, and leave both open: `usbipd attach --wsl --busid 2-3 --auto-attach`
5. In the Linux window (Ubuntu), these two lines, once. They ask for your password; type it only there.
   ```bash
   echo 'SUBSYSTEM=="usb", ENV{DEVTYPE}=="usb_device", ENV{ID_DEBUG_APPLIANCE}=="android", GROUP="plugdev", MODE="0660"' | sudo tee /etc/udev/rules.d/71-android-plugdev.rules
   sudo udevadm control --reload
   ```
   Then unplug both phones and plug them in again.
6. Each phone asks "Allow USB debugging?". Choose **always allow**.
7. Check in the Linux window: `~/Android/Sdk/platform-tools/adb devices`. The word `device` must stand there twice. If it says `no permissions`, do step 5 again. If it says `unauthorized`, do step 6. If no phone is there, do step 4.

## Part 2: start the test
In the Linux window:
```bash
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/projects/yaarian
npx tsx scripts/phone-call-test.ts --proof b
```
- After "Step 1" nothing new appears for about ten seconds. That is normal.
- The first time, it installs the app on both phones. That can take some minutes, and a phone may ask you to allow it.
- **"Step 7: watch and measure ... waiting for Ctrl-C (not measured yet)" means: ready.** Now go on with the phones.
- Leave this window open until the end.
- If it stops with a message, do what the message says once. If that does not help, send the message to the orchestrator.

## Three rules
1. Only this one test: no second test folder, no other program that uses the phones.
2. Both USB cables stay plugged in from the first Start to the end.
3. If anything is strange, or you still hear sound when you should not, press **Ctrl-C once** in the Linux window. It closes the app on both phones, and the microphones stop. No last line says "finished": it is finished when you can type in the window again (a few seconds, or up to 5 minutes while an app is being installed). Then write to the orchestrator.

If that window was closed or crashed, nothing stops by itself. Close the app on both phones, open a Linux window, type the `cd` line from part 2, and then `npx tsx scripts/phone-call-test.ts --stop`.

## Part 3: before the call
- Two people are best. The app does not ring: phone B only shows the call, for 60 seconds.
- Bluetooth off, no headset, volume up, both screens awake. Keep the phones as far apart as the cables allow, otherwise you hear each other through the air.
- During a call, do not press Back or Home, and do not lock the phone.

## Part 4: the call (phone A calls, phone B answers)
| Step | Phone | The screen says | You do |
|---|---|---|---|
| 1 | both | "Phone test" | Tap **Start** |
| 2 | both | "Setting up this phone…" and similar lines | Wait |
| 3 | both | Android may ask for the microphone | Allow it |
| 4 | both | "Ready. Tap Call only when both phones show Ready. …" | Wait until **both** say Ready |
| 5 | A | "Ready. …" | Tap **Call** |
| 6 | B | "Your friend is calling you" | Tap **Accept** |
| 7 | both | "Connecting…", "Waiting for Your friend…", "Connecting audio…", then "On a call with Your friend" and a clock | Wait. If it takes longer than 15 seconds, write it down |
| 8 | both | The clock runs | Take turns talking. Hold the phone to your ear as in a normal call |
| 9 | both | **I hear the other side** | Tap it when you hear the other person |
| 10 | A | After one or two minutes | Tap **End call** |
| 11 | both | "The call ended." On B, "The call lost its connection." is fine here too | **Is it silent on both?** Then tap **Close** |
| 12 | both | "Ready. …" | Wait until both say Ready |
| 13 | A, then B | | **Call again** on A, **Accept** on B |
| 14 | B | The clock runs on both | Tap **Block** |
| 15 | both | B: "This call can't continue." A: "The call ended." or "The call lost its connection." | **Is it silent on both?** Then tap **Close** |
| 16 | both | "These two phones may not call each other any more. …" and no Call button | This is the good end |
| 17 | computer | | Press **Ctrl-C** once and wait until you can type again. "Not measured yet" is normal |

If this went well, a second round with a five-minute call is welcome.

## If something else happens
| You see | You do |
|---|---|
| One phone ended or lost the call, the other still shows the clock or "Waiting…" | Tap **End call** on that phone at once. It does not always end by itself. Write it down |
| "The call lost its connection." although nobody tapped End or Block | **Close** on both, and try once more. If it happens twice, close the app and open it again |
| B shows nothing although A is calling | Let it run out, then **Call again** on A |
| "Still checking. Check the cable…" or "Can't reach Yaarian…" | Check the cables, and that the command is still running |
| "We don't know if this person is blocked. Please try again." | Tap Block again there, and write it down |
| You hear nothing, or only one of you hears | Do not repair anything. Turn the volume up once, then write down who hears whom |
| "More than one other phone was found" | Ctrl-C, then start the command again |
| A red screen | Take a photo of it. The computer keeps no record of it |
| Anything else | Write down the words on the screen |

## Please write down
- who heard whom (A hears B, B hears A), and how clearly
- how long it took until the first sound
- whether it was silent after End and after Block
- every unexpected sentence

Do not send names, phone numbers, or the files in the `data` folder.
