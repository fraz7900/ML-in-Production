from subprocess import check_output
def git(*args):
    return check_output(['git',*args]).decode()
base='d86c7b89'
one,two=git('show','-s','--format=%P','f3e5b051').split()
join='f3e5b051'
def changed(x,y):
    return set(git('diff','--name-only',x,y).splitlines())
a,b=changed(base,one),changed(base,two)
assert changed(base,join)==a|b
for p in sorted(a|b):
    get=lambda ref: git('show',ref+':'+p)
    if p in a&b:
        assert p.endswith('/call-step.ts')
        target=get(one)
        for start,end in [('const ready','const due'),('/** A call that is left','/**\n * A call of a due pair')]:
            old=get(base)
            new=get(two)
            first='// A call that is over' if start=='const ready' else '/**\n * A call that is left'
            replace=new[new.index(first):new.index(end)]
            if start=='const ready':
                assert old[old.index(start):old.index(end)] in target
                target=target.replace(old[old.index(start):old.index(end)],replace)
            else:
                target=target[:target.index(start)]+replace+target[target.index('/**\n * The calls `c` of due pairs'):]
    else: target=get(one if p in a else two)
    assert target==get(join),p
    print('exact',p)

