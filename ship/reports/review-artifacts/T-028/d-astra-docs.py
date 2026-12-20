"""Run from the repo root with python3 -B. Inputs pinned to PR #75 and #80."""
import subprocess

def show(ref, path):
    return subprocess.check_output(['git','show',ref+':projects/yaarian/'+path],text=True)

doc = 'docs/revision-design-addendum-watermark.md'
head = show('38e45e9',doc)
approved = show('fa063bb',doc)
assert head.split('Keep the offer paired')[1] == approved.split('Keep the offer paired')[1]
print('D-111 inventory and behaviour unchanged from fa063bb')
for path in [doc,'docs/revision-design.md']:
    for n,line in enumerate(show('38e45e9',path).splitlines(),1):
        if 'still require a new human' in line or 'still needs a separate human' in line:
            print('902',path,n,line)
print('904 unlisted v1 assertions that need a v1 mode')
assert 'misc.test.ts' not in head
for n,line in enumerate(show('a7edf81','apps/mobile/__tests__/misc.test.ts').splitlines(),1):
    if n in (166,215,216):
        print(n,line.strip())
print('905 old strict settings reply consumer')
for ref in ('38e45e9','a7edf81'):
    for line in show(ref,'apps/mobile/src/api/client.ts').splitlines():
        if 'response: CallSettings' in line:
            print(ref,line.strip())
schema = show('38e45e9','packages/shared/src/consent.ts').split('export const CallSettings = z.strictObject({')[1].split('});')[0]
assert 'revision:' not in schema
print('The pre-76 strict schema rejects a revision key')
