from pathlib import Path
exec(Path(__file__).with_name('astra-mutations.py').read_text().split('mutate("follow"')[0])
mutate('direct-wide','delivery.ts',[('new Gate(WORKERS)','new Gate(40)')],['extra'],'Astra direct')
