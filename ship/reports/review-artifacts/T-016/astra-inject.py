# Run in a disposable backend copy with the head backend.test.ts and isolated test-db.ts.
from pathlib import Path
source=Path('src/backend.test.ts').read_text()
assert source.rstrip().endswith('});')
Path('src/astra.test.ts').write_text(source.rstrip()[:-3]+Path(__file__).with_name('astra-probes.ts').read_text()+'\n});\n')
