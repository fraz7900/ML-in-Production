from run import run
# Keep the first app's references even after the next cases build their own apps.
for f in ("normal","hang"):
    run(f+"-head",["j5a-together"],"601:.*small cleaning|602:|610:|J5a starts|observe hung close",f,config="extra.config.mjs")
# Last, run clean and loaded measurements and drop our test database.
import timing
