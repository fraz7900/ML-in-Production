## T-041 S7 P7t: all texts of the practice-call screens

`agent/T-041-s7-p7t-texts`, from `429e3a63`

**For users:** nothing yet; practice screens stay switched off. The error texts read as before.

**Changes:** new `viewmodel/practiceTexts.ts`: every text of the plan's sections 1.1 to 1.3 and 4, the language names, and `refusalText`/`saidText` for the runtimes' words. `errorText.ts` takes the five practice texts, the rate limit and the generic text from there.

**Tests:** `practiceTexts.test.ts`: the user's three sentences letter by letter; "may be busy" is the only word about somebody; the language names and an unknown code.

**Limits:** the screens that show these texts are P7 and P9.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
