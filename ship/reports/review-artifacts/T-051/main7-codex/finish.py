import subprocess as sp
def docker(*args):
    return sp.check_output(['docker',*args],text=True).strip()
for name in ['yaarian-set-try-62dbcdf3','yaarian-set-try-2f7a9df9','yaarian-set-try-8b6a247f',
             'yaarian-door-try-c73102b5','yaarian-main7-astra','yaarian-main7-astra-door']:
    for cmd in [['ps','-aq'],['network','ls','-q']]:
        assert not docker(*cmd,'--filter','label=com.docker.compose.project='+name), (name,cmd)
    print(name,'0 containers, 0 networks')
assert not docker('image','ls','-q','yaarian-main7-astra')
for suffix,revision in [('a','bcc3633a8c4858bb0d69de24da83bdb90e32e82b'),('b','b'*40)]:
    ref='yaarian-backend:main7-'+suffix
    assert docker('image','inspect','-f','{{index .Config.Labels "org.opencontainers.image.revision"}}',ref)==revision
    print(docker('image','rm',ref))
    assert not docker('image','ls','-q',ref)
print('0 main7 images or command tags')
