import pathlib
p=pathlib.Path("data/s4-4i-opus-r2/foreign.mjs"); t=p.read_text()
def rep(a,b):
    global t
    assert t.count(a)==1,a; t=t.replace(a,b)
rep("    fs.copyFileSync(r.path, `${r.path}.dead`);\n    dead(what);","    if (!fs.existsSync(r.path)) { dead(null); return new Promise(() => {}); }\n    fs.copyFileSync(r.path, `${r.path}.dead`);\n    dead(what);")
rep("  if (where === crashedNow) return null;","  if (where === crashedNow) return null;\n  if (where === null) return \"no note yet\";")
rep("  return later(r);\n}","  Object.assign(r.world, { backend: false, metro: false });\n  return later(r);\n}")
rep("""[["run", START, async""","""process.argv[2] === "kill" ? [] : [["run", START, async""")
p.write_text(t)
