import json, sys

path, *ids = sys.argv[1:]
doc = json.load(open(path))
print(doc.get("summary", ""))
for f in doc["findings"]:
    if ids and f["id"] not in ids:
        continue
    print(f"\n## {f['id']} {f['severity']} {f['status']} {f.get('file')}:{f.get('line')}\n{f['title']}\n{f['evidence']}\nTEST: {f.get('test')}")
