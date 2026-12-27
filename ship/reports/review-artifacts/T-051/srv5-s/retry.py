from run import run,scratch
for log in sorted(scratch.glob("clean-lock-sites*.log")):
    if "exit=0" in log.read_text().splitlines()[0]:continue
    file=log.stem.removeprefix("clean-")
    assert run("retry-"+file,[file],cpu=13)==0

