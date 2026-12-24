import pathlib
p=pathlib.Path("data/s4-4i-opus-r2/fake-adb.mjs"); t=p.read_text()
a='else console.log("34");'
assert t.count(a)==1
t=t.replace(a,'''else if (words.includes("am start")) { writeFileSync(join(state, `open-${serial}`), "yes"); console.log("Starting: Intent"); }
else if (words.includes("am force-stop")) writeFileSync(join(state, `open-${serial}`), "no");
else if (words.includes("pidof")) { if (existsSync(join(state, `open-${serial}`)) && readFileSync(join(state, `open-${serial}`), "utf8") === "yes") console.log("4711"); else process.exit(1); }
else console.log("34");''')
p.write_text(t)
