try{await import('./perf.mts')}catch(e){console.log(e)}
process.argv.push('clean','reverseGroup','wrongId','reverseTie','lateRollback','afterSet','wrongCap','dryMessages','dueAdd','firstOnly','finalOnly')
await import('./tests.mts')
