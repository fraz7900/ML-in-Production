from pathlib import Path
exec((Path(__file__).parent/'checks.py').read_text().split("run('pending'")[0])
run('finish',store,'await this.storage.deleteItem(CLEANUP_KEY); // a failure','// a failure')
run('order',store,'await this.storage.setItem(CLEANUP_KEY, JSON.stringify(intent)).catch(() => undefined);\n      await this.deleteKeys(intent.sessionKey, intent.quietAccountId);','await this.deleteKeys(intent.sessionKey, intent.quietAccountId);\n      await this.storage.setItem(CLEANUP_KEY, JSON.stringify(intent)).catch(() => undefined);')
