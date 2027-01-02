"""Compare the same 577 assertion with a default resolved promise."""
from pathlib import Path
tests = Path("projects/yaarian/apps/mobile/__tests__")
source = (tests / "loaderStore.test.ts").read_text()
needle = 'jest.fn<Promise<string>, []>().mockRejectedValueOnce(new ApiError("client_too_old", 403)).mockRejectedValueOnce(new ApiError("not_found", 404))'
assert source.count(needle) == 1
control = source.replace(needle, needle + '.mockResolvedValue("fallback")')
mock = (tests / "zz-older-red577.test.ts").read_text().splitlines()[0]
for version, prefix in [("head", ""), ("old", mock)]:
    with (tests / f"zz-older-{version}577.test.ts").open("x") as target:
        target.write(prefix + "\n" + control)
