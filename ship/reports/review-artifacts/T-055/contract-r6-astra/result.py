import json
from pathlib import Path
root=Path('/home/fraz79/projects/paseo-trial-repo/data/reviews')
data={}
for name in ['astra-r2','opus-r5']:
 for f in json.loads((root/f't055-0-{name}.json').read_text())['findings']:
  data.setdefault(int(f['id'].split('-')[-1]),f)
def update(i,line,text,status='fixed',test='check.mjs'):
 f=data[i]
 f.update(status=status,line=line,evidence=f['evidence'].split(']')[0]+'] '+text,test='data/contract-r6-astra/'+test)
update(246,123,'All 3328 path variants across m.me, t.me, forms.gle, goo.gl, bit.do, tiny.cc and tr.im are refused by ProfileUpdate at head, including case changes. Named reproductions fail Bio writes too and StoredBio still reads them.')
update(247,101,'The same 12 calls took 1107 ms at 52d340eb and 0.142 ms at head. The new index scans move monotonically. No exponential pattern found elsewhere. NEXT_THING can retry a suffix of punctuation quadratically within the 320-unit input cap. Worst observed 1.73 ms across 62988 generated inputs.','fixed','check.mjs, stress.mjs')
update(248,173,'9870000000 and 9990000000 now fail both write schemas. The bare quantity has at most nine digits. See 249 for a different, grouped exception.')
update(261,158,'All three comma lists and the named Indian, spaced and dotted quantities pass. Two short dates, long tennis scores and non-round schedules remain refused by the intentional combined limit.','open')
update(262,26,'All named bio witnesses appear in the green suite. The language and interest cases remain outside this delta.','fixed','test.log')
update(263,9,'The new wording quantifies both intentional limitations. Both earlier 11-digit examples still pass in parts. See 249 for the newly excluded thousands.')
update(264,8,'Insta.Chai.Me and My.Shop.Online still pass. The head now explicitly names dotted mottos.')
update(96,131,'AI.ML/data still fails. Newly refused chai.Do/karo and tea.Do/try it are syntactically identical to links using the targeted services. M.Me too also now fails. Intentional price of case-insensitive host checks.','open')
update(99,123,'Spaced handles and rare signs such as @ name and 0300°123°4567 still pass as expected.','open')
update(234,172,'1,00,00,000 now passes. My kids: 2, 5, 7, 11, 13 still fails as intended.','open')
for i,line in [(141,94),(142,88),(143,79),(231,186),(97,118),(98,153),(232,101),(233,133),(235,44)]:
 data[i]['line']=line
for i in [141,142,143,231,97,98,232,233,235,236,153]:
 f=data[i]
 f['evidence']=f['evidence'].split(']')[0]+'] Carried from Astra r2. '+f['evidence'].split('] ')[1]
def finding(i,line,title,text,kind='regression',file='bio.ts',test='check.mjs'):
 data[i]=dict(id=f'F-T-055-{i}',severity='MINOR',status='open',file='projects/yaarian/packages/shared/src/'+file,line=line,title=title,evidence='[ordinary mistake] '+text,test='data/contract-r6-astra/'+test,decision=None,**{'class':kind})
finding(249,158,'Whole thousands also exempt part of a longer number, omitted from the header','Both Bio and ProfileUpdate now accept 987,000, 1234 and 0300, 12,000, 34. The base refused both. The comma-grouped part is removed before either count. No year, date or round hour is needed. This requires special grouping and three consecutive zeros, so it is a narrow intentional tradeoff like 263. Mention whole thousands on line 9 or exempt them only in a list of amounts. The plain and standard space-grouped controls remain refused.')
data[249]['evidence']+=' In numbers.mjs this added 681 of 200000 synthetic 10–12 digit strings beyond those expressible using years or round hours. This measures possible cuts, not real-world usage.'
data[249]['test']='data/contract-r6-astra/check.mjs, numbers.mjs'
update(261,158,'Fixed for the requested quantities. All three comma lists and the named Indian, spaced and dotted quantities pass. Two short dates, long tennis scores and non-round schedules remain refused by the intentional combined limit. Across 565 earlier examples 12 newly pass and none newly fail.','fixed','check.mjs, honest.mjs')
update(262,26,'The named bio witnesses are green. Restoring the corresponding faults individually made the tests fail for hours, counting, verses, quantities, sessions, dates and addresses. Three older mutations without earlier examples still survive with witnesses 25-27, 12345 (hoursAny), 24-12, 123 (hoursTo23), 2010----2015 (yearsFar). No opener changes in scope. New lines covered by 250.','fixed','faults.py, verified.log')
update(263,9,'The two sizes are now given. Across four seeded groups of 50000 synthetic numbers, year or round-hour cuts alone cover 16.74–19.62 percent. All 50000 nine-digit samples pass as pairs plus a digit. This supports an approximation for these shapes, not a measured population rate. See 249 for the extra exemption.','fixed','numbers.mjs')
finding(250,57,'The new tests miss two short-link endings and several quantity bounds','Removing cc or im lets Tiny.Cc/test or Tr.Im/test pass. Removing t also lets t.Me/name pass. Allowing a leading zero in comma groups admits 030,000,000,000. Widening the first group admits 9876543,000. Allowing one more lakh group admits 9,87,65,43,200. Each changed the result in the loaded module with all 267 bio tests green. Add those refusal cases. See verified.log for individual results.','new','bio.test.ts','faults.py, fault.mjs, verified.log')
finding(251,113,'Decorative triple colons after a time now trigger the address check','10:30::: passed at base and now fails Bio and ProfileUpdate. Empty groups count as compression regardless of their number. Ordinary 10:30 and 10:30:15 still pass. The double-colon form was already refused. This looks harmless for ordinary schedules. No need to complicate the parser for this alone.',test='check.mjs, colon.mjs')
summary='PASS. T-055 contract only, 52d340eb..4967cfd0. No new gating finding. 153 stays open for the server and app, outside this contract delta. New MINOR 249–251. Build, 679 shared tests, workspace typecheck and ESLint on packages/shared/src passed. Vitest ran with fsModuleCache false and one worker at a time. 67 mutations plus control, each confirmed at runtime. 44 caught, 23 survived, 21 survivors have changed answers. Removing either double-empty guard alone still leaves an empty field, so those two have no demonstrated effect. See verified.log. No newly accepted address among 2197 colon cases. Header describes the intended app, staff and server behavior. Shared schemas enforce tidy bounded writes and permit legacy card reads, with filtering exceptions in 99 and 249. No phone, Hermes runtime, app, staff, HTTP, database, container, full suite, scripts/check.sh or rerun of all historical mutations. No tracked changes.'
Path('../t055-0-astra-r3.json').write_text(json.dumps(dict(summary=summary,findings=list(data.values())),ensure_ascii=False,indent=2)+'\n')

