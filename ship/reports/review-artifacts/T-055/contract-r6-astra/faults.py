import subprocess, json, os, pathlib
d=pathlib.Path.cwd()
cwd=d/'../../projects/yaarian/packages/shared'
cases=[
('control',0,'','','m.Me/name'),
('old',0,'','','1:gg:gg:1'),
('m',123,'[tm]','t','m.Me/name'),
('t',123,'[tm]','m','t.Me/name'),
('bound',123,'(?:^|[^\\p{L}\\p{N}])[tm]','[tm]','I am.Me too'),
('case',123,'/iu,','/u,','M.Me/name'),
('gle',131,'|gle','','Forms.Gle/test'),
('gl',131,'|gl|','|','Goo.Gl/test'),
('do',131,'|do','','Bit.Do/test'),
('cc',131,'|cc','','Tiny.Cc/test'),
('im',131,'|im','','Tr.Im/test'),
('hostlength',131,'{2}','{3}','Tr.Im/test'),
('pathcase',131,'"iu"','"u"','Forms.Gle/test'),
('empty',102,'part !== "" && ','','2001:db8::1'),
('left',105,'while','if','ip:my:2001:db8::1'),
('right',106,'while','if','2001:db8::1:port:ip'),
('noleft',105,'while (','while (false && ','ip:2001:db8::1'),
('noright',106,'while (','while (false && ','2001:db8::1:port'),
('front',108,'from += 1','from += 0',':10:30'),
('back',109,'to -= 1','to -= 0','10:30:'),
('frontBoth',108,' && parts[from + 1] !== ""','','::10:30'),
('backBoth',109,' && parts[to - 2] !== ""','','10:30::'),
('digit',112,'!/\\d/u.test(groups[0] ?? "")','false','Dad::2 kids'),
('middle',112,'groups.some(noGroup)','false','1::Tea:2'),
('full',113,'=== 8','>= 7','1:a:b:c:d:e:f'),
('one',113,'>= 2','>= 1','Room 5:: tea'),
('three',113,'>= 2','>= 3','2001:db8::'),
('noThousands',158,'[1-9]','X','Rs 10,000, 20,000, 50,000'),
('leading',158,'[1-9]','[0-9]','030,000,000,000'),
('large',158,'{0,2}','{0,6}','9876543,000'),
('trailing',158,'000',r'\\d00','987,100, 1234'),
('oneGroup',158,')+',')','1,000,000, 2,000,000'),
('ascii',143,r'\\u060c\\u066c','','١٬٠٠٠٬٠٠٠ خطوة'),
('leadingDot',170,'[1-9]','[0-9]','030 000 000 000'),
('anyDot',170,r'[\\s.]','.','300-000-000'),
('leadingM',171,'[1-9]','[0-9]','01 500 000'),
('same',171,r'\\1','.', '1 500.000'),
('anyM',171,r'\\d\\d0',r'\\d\\d\\d','1 523 000'),
('spaceM',171,r'\\s.', '.','1 500 000'),
('dotM',171,r'\\s.', r'\\s','1.500.000'),
('leadingL',172,'[1-9]','[0-9]','03,00,12,300'),
('singleL',172,'{1,2}','{1}','1,00,00,000'),
('longL',172,'{1,2}','{1,3}','9,87,65,43,200'),
('anyL',172,r'\\d00',r'\\d\\d\\d','12,34,567'),
('allL',172,r'\\d00','000','10,00,500 rupees'),
('leadingN',173,'[1-9]','[0-9]','030000000'),
('longN',173,'{4,6}','{4,7}','9870000000'),
('anyN',173,'{0,2}','{0,5}','9876540000'),
('noN',173,'[1-9]','X','1250000 steps'),
('roundGone',157,'`$','`X$','Open 10:00-13:00, 15:00-19:00'),
('roundAny',148,'[05]',r'\\d','03:00-12:34, 567'),
('roundTen',148,'[05]','0','Open 10:15-13:45, 15:15-19:45'),
('roundOneSide',157,'{ROUND_HOUR}`','{HOUR}`','03:00-12:34, 567'),
('roundOtherSide',157,'`$'+'{ROUND_HOUR}','`$'+'{HOUR}','03:12-12:30, 567'),
('countHonestToo',186,'countDigits(doubtful)','countDigits([run])','Teacher 2010-2015, 9-5, 24/7, 365 days'),
('roundNumberMany',173,'{0,2}0{4,6}','*0{2,}','3001234500'),
('verseChapterAny',169,r'(?:1[0-5]\\d|[1-9]\\d?)',r'\\d{1,3}','999:12, 34'),
('verseChapterTwo',169,r'1[0-5]\\d|','','Psalm 119:105, 2 kids'),
('verseAny',163,'[12]',r'\\d','2:300-999'),
('minutesGone',165,'`$','`X$','Open 10:12-13:47, 2 cats'),
('hoursNoZero',147,'[01]','1','Open 08.30-12.30, 13.30-17.30'),
('sessionDash',153,'$'+'{DASH}','-','2019–23, 3 kids'),
('sessionAnySign',153,'(?:/|$'+'{DASH})',r'\\D','2019.23, 3 kids'),
('dateSame',154,r'\\1','[./-]','12/05.1990, 0300 12'),
('v4PointStart',94,r'(?:^|\\D)',r'\\D','.192.0.2.1'),
('hoursAny',147,r'(?:[01]?\\d|2[0-4])',r'\\d\\d?','25-27, 12345'),
('hoursTo23',147,'[0-4]','[0-3]','24-12, 123'),
('yearsFar',152,'{1,3}','*','2010----2015')]
for case in cases:
 name=case[0]
 args=['../../node_modules/.bin/vitest','run','src/bio.test.ts','--config',str(d/'fault.mjs'),'--configLoader','native']
 if name=='old':args+=['-t','answers at once for words between colons']
 before=(d/'executed.log').stat().st_size if (d/'executed.log').exists() else 0
 with (d/(name+'.txt')).open('w') as f:
  p=subprocess.run(args,cwd=cwd,env={**os.environ,'FAULT':json.dumps(case)},stdout=f,stderr=subprocess.STDOUT,timeout=25)
 log=(d/(name+'.txt')).read_text()
 run=(d/'executed.log').read_text()[before:].strip()
 if not run or json.loads(run)[0]!=name or 'Tests ' not in log:raise Exception(name,log[-900:])
 print('caught' if p.returncode else 'green',run,case[-1],flush=True)

