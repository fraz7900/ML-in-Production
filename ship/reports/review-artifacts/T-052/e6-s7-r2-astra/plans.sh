cd data/t052-s7r2-a
python3 -c 'from pathlib import Path
a=Path("astra.mjs").read_text()
Path("fault-list.mjs").write_text("export "+a[a.index("const injected"):a.index("const [file,from,to]")])'
cat result.json
