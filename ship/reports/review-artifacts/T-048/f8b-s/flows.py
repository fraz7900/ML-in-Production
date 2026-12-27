from steps import check,here,app,subprocess
for mode in ['964d5afd','31510086']:
 for source in ['screens/ProfileScreen.tsx','ui/ReportPanel.tsx','viewmodel/askedRequests.ts','viewmodel/safetyOutbox.ts']:
  (here/(mode+'-'+source.split('/')[-1])).write_bytes(subprocess.check_output(['git','show',mode+':projects/yaarian/apps/mobile/src/'+source],cwd=app))
for mode in ['clean','964d5afd','31510086']:
 check('flows-'+mode,mode,['flows'])
