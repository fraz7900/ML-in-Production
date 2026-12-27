from check import *

check('oneJob',j,'602:',(a,'if (closing) return;\n      timer =','if (closing) { console.error("MARK"); await startSmallClean(maintenancePool, logging.warnNotice).close(); return; }\n      timer ='))
check('unusedPool',j,'601:',(a,'await readyPool.end();','console.error("MARK");'))
check('lateThrow',j,'610:',(a,'noticeTimer.unref();','noticeTimer.unref(); console.error("MARK"); throw new Error("after intervals");'))
check('sync',j,'602:',(j+'.test','  // Fake timers only to make Fastify give up on the hook at once.', '''  const buildApp = () => { console.error("MARK"); throw new Error("synchronous construction failure"); };
  globalThis.probeSuite = suite;
  // Fake timers only to make Fastify give up on the hook at once.
'''.rstrip()))

phone=Path('scripts/phone-test-gaps.test.ts')
original=phone.read_text()
try:
    phone.write_text(original+"""
it("S_PROBE_640 set inherited name", () => { process.env.constructor = 'test'; assert.ok(Object.hasOwn(process.env, 'constructor')); });
it("S_PROBE_640 no inherited name remains", () => { assert.ok(!Object.hasOwn(process.env, 'constructor')); });
""")
    with (here/'env.log').open('w') as f:
        run(['node','--import','tsx',str(phone)],stdout=f,stderr=STDOUT,check=True)
finally:
    phone.write_text(original)
