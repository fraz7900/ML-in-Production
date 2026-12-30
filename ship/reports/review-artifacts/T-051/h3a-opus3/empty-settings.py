"""Empties the settings files (invented secrets) that this review's forced failures left in its own scratch. Prints no value."""
import pathlib
HERE = pathlib.Path(__file__).resolve().parent
for one in sorted(HERE.glob("*/*/data/server-set-try-*/server.env")) + sorted(HERE.glob("*/data/server-set-try-*/server.env")):
    if "planted" in one.parts:
        continue
    size = one.stat().st_size
    one.write_text("")
    print(one.relative_to(HERE), size, "-> 0")
