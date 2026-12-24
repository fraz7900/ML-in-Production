import pathlib
p=pathlib.Path("data/s4-4i-opus-r2/lib.mjs"); t=p.read_text()
def rep(a,b):
    global t
    assert t.count(a)==1,(a,t.count(a)); t=t.replace(a,b)
rep("      w.foreign.delete(key);\n    } else if (words.includes(\"am force-stop\")) w.open.delete(s);",
"""      if (w.foreign.delete(key)) w.hits.push(words);
    } else if (words.includes("pidof")) return w.open.has(s) ? ok("4711\\n") : bad("");
    else if (words.includes("am force-stop")) { w.open.delete(s); if (w.foreignApp.delete(s)) w.hits.push(words); }""")
rep("lk: null, foreign: new Set() }","lk: null, foreign: new Set(), foreignApp: new Set(), hits: [] }")
rep("opus-1441-","opus-1741-")
p.write_text(t)
for f in ["proc.mjs"]:
    p=pathlib.Path("data/s4-4i-opus-r2/"+f); s=p.read_text().replace("s4-4i-opus-r1","s4-4i-opus-r2"); p.write_text(s)
