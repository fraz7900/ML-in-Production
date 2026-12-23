"""F-T-041-711: plant the email time in another person's profile (scratch copies mut and mut2). `plant` or `restore`."""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
clean = (HERE / "profiles.keep.ts").read_text()
CARD = 'return ProfileCard.parse(row);\n  });\n\n  app.get("/v1/discovery"'
LEAK = ('return { ...ProfileCard.parse(row), ...(await one(pool, `SELECT ${["email", "confirmed", "at"].join("_")} AS "emailConfirmedAt" '
        'FROM accounts WHERE id = $1`, [other])) };\n  });\n\n  app.get("/v1/discovery"')
assert clean.count(CARD) == 1
for copy in ("mut", "mut2"):
    (HERE / copy / "src/profiles.ts").write_text(clean.replace(CARD, LEAK) if sys.argv[1] == "plant" else clean)
# The proposed repair of the test: the first test searches its four replies in every form too.
test = (HERE / "head/src/account-created-at-privacy.test.ts").read_text()
LINE = "      expect(response.body).not.toContain(MARKER);\n    }\n  });"
assert test.count(LINE) == 1
(HERE / "mut2/src/zz-repaired-privacy.test.ts").write_text(
    test.replace(LINE, "      expect(response.body).not.toContain(MARKER);\n      expect(leaks(response.body)).toBe(false);\n    }\n  });"))
