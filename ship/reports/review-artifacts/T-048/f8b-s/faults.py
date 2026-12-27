from steps import check,here
for fault in ['I1','X1','L4','absent','identity','closed','friendSeq','stale','refused','failure']:
 test='f9ProfileLines' if fault in ['friendSeq','stale','refused','failure'] else 'f8bReportWords'
 check('fault-'+fault,fault,[test])
 print([l for l in (here/('fault-'+fault+'.log')).read_text().splitlines() if '●' in l or 'Tests:' in l],flush=True)
