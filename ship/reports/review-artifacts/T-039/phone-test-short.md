# First phone test by ear: the short version

About 30 minutes. You need: this computer, two Android phones, two USB cables, and best a second person. The long guide with help for problems: `phone-session-guide.md` beside this file.

**You install nothing by hand on the phones.** The command puts the test app on both.

## A. Connect the phones (only the first time, about 10 minutes)
1. On each phone: Settings, About phone, tap "Build number" seven times. Then in Developer options turn on **USB debugging**. While you are in "About phone", write down the **Android version** of each phone.
2. Plug both phones into the computer.
3. In Windows PowerShell: `usbipd list`. Find the two phones and note their numbers (like `2-3`).
4. In PowerShell **as administrator**, once for each phone with its number: `usbipd bind --busid 2-3`. Close that window.
5. In two normal PowerShell windows, one for each phone, and leave both open: `usbipd attach --wsl --busid 2-3 --auto-attach`
6. In the Ubuntu window, these two lines (it asks for your password):
   ```bash
   echo 'SUBSYSTEM=="usb", ENV{DEVTYPE}=="usb_device", ENV{ID_DEBUG_APPLIANCE}=="android", GROUP="plugdev", MODE="0660"' | sudo tee /etc/udev/rules.d/71-android-plugdev.rules
   sudo udevadm control --reload
   ```
   Unplug both phones and plug them in again.
7. On each phone: "Allow USB debugging?" Choose **always allow**.
8. Check in Ubuntu: `~/Android/Sdk/platform-tools/adb devices`. The word `device` must stand there twice.

## B. Start
In the Ubuntu window:
```bash
cd ~/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/projects/yaarian
npx tsx scripts/phone-call-test.ts --proof b
```
Wait for the line that begins with **"Step 7"**. The first time takes some minutes. Leave the window open.

## C. The call
Bluetooth off, no headset, volume up, phones far apart. Do not lock the phones or press Back or Home.
1. Both phones: **Start**. Allow the microphone. Wait until both say **Ready**.
2. Phone A: **Call**. Phone B: **Accept** (it does not ring, look at the screen).
3. Talk in turns for one or two minutes, with the phone at your ear. Tap **I hear the other side** when you do.
4. Phone A: **End call**. Listen: is it silent on both? Then **Close** on both.
5. When both say Ready again: A **Call again**, B **Accept**. Then B taps **Block**. Listen again: silent on both? A sees only that the call ended.
6. In the Ubuntu window press **Ctrl-C** once and wait until you can type again.

## D. What to listen for, and to tell us
- Does A hear B? Does B hear A? Clear, or with breaks or echo?
- How many seconds until the first sound?
- Is it really silent after End, and after Block?
- Any sentence on the screen that surprised you, and the two Android versions.

**If anything is strange, or you still hear sound when you should not: press Ctrl-C once.** That closes the app on both phones and stops the microphones. Please send no names, phone numbers or files from the `data` folder.
