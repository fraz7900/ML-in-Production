import json
from pathlib import Path
src="projects/yaarian/packages/shared/src/"
folder="data/contract-r5-astra/"
rows=[]
def old(n,line,evidence,test="honest",status="fixed"):
 x=next(x for x in json.load(open("../t055-0-opus-r4.json"))["findings"] if x["id"]=="F-T-055-"+str(n))
 x.update(line=line,status=status,evidence=x["evidence"].split("]")[0]+"] "+evidence,test=folder+test+".mjs")
 rows.append(x)
def add(n,line,title,evidence,severity="MINOR",kind="regression",test="probe"):
 rows.append(dict(id="F-T-055-"+str(n),line=line,title=title,evidence="[ordinary mistake] "+evidence,severity=severity,status="open",file=src+"bio.ts",test=folder+test+".mjs",decision=None,**{"class":kind}))
old(141,92,"All five original reproductions now fail writes and pass card reads. A few unusual IPv6 literals still pass, see 232.","contact.test")
old(142,86,"Both currency signs refused. None of the 2253 tested separators passed.","contact.test")
old(143,77,"Both adjacent rows now preserve 2010-2015.","contact.test")
old(231,179,"0/20000 pairs accepted vs 20000/20000 at 18fa131e. The single round quantity exception remains narrower than the original arbitrary-number defect.","ways")
old(153,200,"Contract part fixed. A successful acceptance can return the sender friendship directly even at 201 friends. Keep the overall finding open for the server and app, outside this slice. Lost replies still cannot recover the 201st via the capped list.","answer","open")
old(96,121,"Partly fixed. The listed degrees and mixed case, Hindi and Urdu sentences pass. Into AI.ML/data science still fails because the all-capitals path is retained intentionally.","rules3","open")
old(97,112,"The three Com degrees pass, including B.COM. Ltd.Co manager is still refused as a .co site.","rules3")
old(98,157,"Sessions, short dates with dot or slash, hours, 24/7 and the named millions now pass. The remaining list of ages is covered by 234.","rules3")
old(99,115,"The targeted sites, path starts and drawn separators are blocked. Spaced handles, black circled digits, ideographic zero, degree sign and broken bar still pass. The distinct case regression is 246.","rules3","open")
old(232,101,"The named ip. and ellipsis prefixes and colon word cases are fixed. Spaced and Urdu stops remain outside the literal rule. As probe.mjs shows, a single IPv6 group plus compression (2600::) and local ::1 still pass, so avoid claiming all literal addresses. The suffix timing regression is 247.","ways")
old(233,127,"B.Sc.IT, the three-word mottos, Dad::2 kids and years separated by stars now pass. Four-component versions remain a stated exception.","honest")
old(234,162,"Lakh, decimal millions, Arabic separators, B.COM and colon verses improve. Remaining examples include Kids: 2, 5, 7, 11, 13, Gita 2.47, 18.66, 1,00,00,000, B.com and Node.js/React. The two-formation example passes, the longer list still fails.","honest","open")
old(235,23,"All 40 prior applicable faults failed tests on replay, each recorded by the executing module. New coverage gaps in 262.","replay")
rows[-1]["test"]=folder+"replay.py"
old(236,185,"Server-first order documented. Ran requestView, the insert argument builder and openerOf from d4c1ef37 with a stub, then parsed the combined answer. All 20 prompts and five hypothetical placeholder questions pass. Mismatched language or interest fails. The changed fixture hides nothing, the original hello plus question is now explicitly rejected and hello alone passes. A missing opener remains allowed, so the server still owns presence for known questions. Future unknown prompt ids need app fallback for both fields.","server")
add(246,125,"Changing a single letter's case lets the m.me contact link through","The base refused m.Me/name. At head Bio and ProfileUpdate accept it, also M.Me/name and m.mE/name. All parse to the identical m.me host as the refused m.me/name in bio.test.ts. Line 121 requires uniform case, line 125 requires two characters before the dot. This regresses the explicit link rule (bio.ts:4-8, D-544 Q43) for any username on a tested common ending without disguising any character. Treat m.me like t.me, ignoring case with a host boundary. Keep the degree and forgotten space cases.","MAJOR")
add(247,101,"The IPv6 suffix check breaks the shared response time budget on short text","bio.test.ts (answers at once, whatever is sent) budgets 500 ms for the batch. After warmup 12 calls on tidy strings of only 9 to 69 units took 573 ms, vs 1.12 ms at base and 0.25 ms at 18fa131e. Head averaged 2.32, 38.02 and 150.63 ms at 51, 63 and 69 units respectively. Ambiguous overlapping matches within the repeated suffix cause excessive backtracking. This runs synchronously on both writes and local validation. Split once on colons and trim nonhex edge groups with index scans, preserving empty groups. Add a bounded timing regression check.","MAJOR",test="timing")
rows[-2]["evidence"]+=" Forms.Gle/test and Bit.Do/test also pass after the path change. Preserve common link hosts case-insensitively before falling back to the prose heuristic."
add(248,179,"The summary of phone exceptions omits solitary long round numbers","9870000000 and 9990000000 were refused at both earlier commits. Both now pass Bio and ProfileUpdate with every digit together. 9870000001 and 9870000000, 1 fail. Lines 166 and 178 explicitly allow a lone round quantity, and the tests require 1,000,000,000 stars. This very narrow collision requires seven trailing zeros at ten ungrouped digits. Document it at lines 6-8 or reserve long quantities for visibly grouped thousands. It does not reopen arbitrary phone pairs.")
summary=("FAIL. 43390d9d..52d340eb, contract only. Two MAJOR regressions, 246 and 247. New MINOR 248. No BLOCKER. 153 contract part fixed, overall open for server and app. "
"Opus 261 MINOR, expected tradeoff in multi-part prices, scores, dates and non-round schedules. Of 258 old texts 38 refused and none newly since 18fa131e. Of 166 additional targeted texts 46 refused, 39 newly (extra.log). "
"262 MINOR, coverage gaps. Of 61 independent mutations 40 caught and 21 survived, including unrestricted round minutes, removal of round hours, broad lakh endings, counting all parts, and language/interest comparisons unreachable with current questions. Runtime markers for each, see fault.py and mutation.log. "
"263 MINOR, the year and round-hour exemptions and all nine-digit pairs are deliberate. The header still misses 248. Mixed.mjs blocked 87022 cases spanning 77 digit rows, 2253 separators, mixed short forms and seeded random numbers. "
"264 MINOR, dotted mottos and three-word hosts are ambiguous and the base already let those pass. 246 involves explicit paths. "
"Shared build, typecheck and 644 tests passed. npm run lint reported 38 errors only in projects/yaarian/data/t041-s7-p3-opus-r2. Lint excluding data/** passed. "
"Hermes compiled 26 literal and 20 constructed patterns plus Android output, rejecting the invalid control. 30000 Expo-transformed comparisons agreed on Node. Node 320-unit sample up to 3.64 ms across repeated samples in expo.log, shorter text far slower in timing.log. "
"No running Hermes or phone available, so runtime parity and device timing unverified. No database, HTTP integration, container, full suite or scripts/check.sh. No tracked changes.")
Path("../t055-0-astra-r2.json").write_text(json.dumps(dict(summary=summary,findings=rows),indent=2,ensure_ascii=False)+"\n")
