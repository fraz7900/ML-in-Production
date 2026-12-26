import json, pathlib
p=pathlib.Path('/home/fraz79/projects/paseo-trial-repo/data/reviews')
ids={48:[565,*range(576,580),626,*range(561,565),566,580,391,*range(616,619),*range(627,631),641,642,606,591],52:[401,402,406,416,421,446,451,454,455,403,411,456,457,458,591,601],54:[91,92,93,94,95,72,73,74,75,36],55:[151,*range(101,107),116,117,118,*range(156,161),152,154,155]}
def prior(last=False):
 d={}
 for t,nums in ids.items():
  for f in sorted(p.glob(f't0{t}-*.json')):
   if 'ledger' in f.name or 'last4' in f.name or ('last3' in f.name and not last):continue
   for r in json.loads(f.read_text()).get("findings",[]):
    if r["id"] in [f"F-T-0{t}-{n}" for n in nums+([496,497,498,106,191] if last else [])]:d[r["id"]]=r
 return d
if __name__=='__main__':
 for k,r in sorted(prior().items()):print(k,r["severity"],r["title"])
