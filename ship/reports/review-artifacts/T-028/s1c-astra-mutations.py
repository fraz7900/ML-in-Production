from pathlib import Path
import shutil, os
d=Path(os.environ['D'])/'mutants'
for name,search,replacement in [
 ('mutual','.refine((offer) => offer.mine || !offer.mutual)',''),
 ('warm','.refine((offer) => offer.warmedUp || !offer.mine)',''),
 ('id','friendshipId: FriendshipId,','friendshipId: z.string(),'),
 ('optional-revision','receipt: ConsentReceipt,','receipt: ConsentReceipt, revision: ResourceRevision.optional(),'),
 ('receipt','receipt: ConsentReceipt,','receipt: z.string(),'),
 ('bits','[AQgw]','[A-Za-z0-9_-]'),
 ('padding','[A-Za-z0-9_-]','[A-Za-z0-9_=-]'),
 ('alphabet','[A-Za-z0-9_-]','[A-Za-z0-9_+/-]'),
 ('body','{ receipt: ConsentReceipt }','{ receipt: z.string() }'),
 ('revision','{ revision: ResourceRevision }','{ revision: z.number() }'),
 ('error','{ error: CallConsentConfirmErrorCode }','{ error: z.string() }'),
 ('overstrict','offer.mine || !offer.mutual','offer.mine === offer.mutual'),
 ('frame-optional','offer: CallConsentOffer }','offer: CallConsentOffer.optional() }'),
 ('frame-revision','offer: CallConsentOffer }','offer: CallConsentOffer, revision: z.int().optional() }'),
 ('frame-id','eventId: EventId, type:','eventId: EventId.optional(), type:'),
 ('frame-strict','event.extend({ v: v2 })','event.extend({ v: v2 }).strip()'),
 ('frame-version','event.extend({ v: v2 })','event.extend({ v: z.number() })'),
 ('frame-state','offer: CallConsentOffer }','offer: CallConsentOffer, state: CallConsentState.optional() }'),
]:
 dest=d/name
 shutil.copytree('projects/yaarian/packages/shared/src',dest)
 f=dest/('signaling.ts' if name.startswith('frame-') else 'consent.ts')
 a,sep,b=f.read_text().rpartition(search)
 assert sep
 f.write_text(a+replacement+b)

# From repo root after npm ci in projects/yaarian, with D set to a fresh
# worktree data/t028-pr80 directory and TMPDIR and caches set under it.
import subprocess,json
root=d.parent
if not (root/'node_modules').exists():
 (root/'node_modules').symlink_to(Path('projects/yaarian/node_modules').resolve())
(root/'package.json').write_text('{"type":"module"}')
for phase in ['original','augmented']:
 if phase=='augmented':
  for folder in d.iterdir():
   shutil.copy(Path(__file__).with_name('s1c-astra-guards.test.ts'),folder)
 report=phase+'.json'
 subprocess.run(['node_modules/.bin/vitest','run','mutants','--maxWorkers=3','--reporter=json','--outputFile='+report],cwd=root)
 results=json.loads((root/report).read_text())['testResults']
 failed={Path(t['name']).parent.name for t in results if t['status']=='failed'}
 assert len(results)==len(list(d.iterdir()))*(2 if phase=='original' else 3)
 print(phase,'survivors',sorted({p.name for p in d.iterdir()}-failed))
