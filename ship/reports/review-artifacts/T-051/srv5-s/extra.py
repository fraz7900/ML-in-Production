from run import run,scratch,env,sp
(scratch/"base.ts").write_bytes(sp.check_output(["git","show","a047413ee6df01e18464124d84fb4ae6797edd95:projects/yaarian/services/backend/src/j5a-together.test.ts"]))
for f,base,case in [
 ("repeat",1,"602:|610:"),("repeat",0,"602:|610:"),("normal",0,"601:.*small cleaning|observe hung close"),
 ("hang",0,"601:.*small cleaning|602:|610:|J5a starts|observe hung close"),("leased",0,"602:|observe pending suite")]:
    env["SRV5_BASE"]=str(base)
    run(f+("-base" if base else "-head"),["j5a-together"],case,f,config="extra.config.mjs")
