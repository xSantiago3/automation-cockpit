"""Runs inside the disposable Kubernetes VM. Creates only lab objects."""
import base64, json, subprocess, secrets
from urllib.request import Request,urlopen
from urllib.error import HTTPError
from pathlib import Path
from urllib.parse import urlencode
def kube(*args):
    return subprocess.check_output(['kubectl','-n','awx',*args],text=True).strip()
def obj(kind,name):
    return json.loads(kube('get',kind,name,'-o','json'))
password=base64.b64decode(obj('secret','command-admin-password')['data']['password'])
auth=base64.b64encode(b'admin:'+password).decode()
addr=obj('service','command-service')['spec']['clusterIP']
def api(route,data=None,token=auth):
    req=Request('http://'+addr+'/api/v2/'+route,headers={'Authorization':'Basic '+token,'Content-Type':'application/json'},data=json.dumps(data).encode() if data is not None else None)
    try:
        with urlopen(req,timeout=30) as r: return json.loads(r.read() or b'{}')
    except HTTPError as e:
        print(route,e.code,e.read()[:250] if 'tokens' not in route and 'users/' not in route else '')
        raise

def ensure(kind,name,**options):
    found=api(kind+'/?'+urlencode(dict(name=name)))['results']
    return found[0] if found else api(kind+'/', dict(name=name,**options))

pvc=obj('pvc','command-projects-claim')
path=Path(obj('pv',pvc['spec']['volumeName'])['spec']['local']['path'])/'aiops_lab'
path.mkdir(exist_ok=True)
tasks={'restore_pool':'payments','restore_index':'postgres','rollback':'gateway','resize':'orders','restore_cache':'redis','scale_workers':'queue'}
for job,target in tasks.items():
    (path/(job+'.yml')).write_text(f"""---
- name: Restore {target} in the isolated store
  hosts: localhost
  connection: local
  gather_facts: false
  tasks:
    - name: Restore simulated HTTP dependency
      ansible.builtin.uri:
        url: http://{target}.default.svc.cluster.local:8080/recover
        method: POST
        status_code: 200
        use_proxy: false
    - name: Verify the entire customer journey
      ansible.builtin.uri:
        url: http://store.default.svc.cluster.local:8080/health
        status_code: 200
        use_proxy: false
""")
org=ensure('organizations','Engineering Lab')['id']
inventory=ensure('inventories','Lab only',organization=org)['id']
if not api(f'inventories/{inventory}/hosts/')['count']:
    api(f'inventories/{inventory}/hosts/',dict(name='localhost',variables='ansible_connection: local'))
project=ensure('projects','Command Center',organization=org,scm_type='',local_path='aiops_lab')['id']
ident=Path('/root/lab-identity')
if not ident.exists():
    ident.write_text(secrets.token_urlsafe(32))
    ident.chmod(0o600)
pw=ident.read_text()
users=api('users/?username=laboperator')['results']
user=(users[0] if users else api('users/',dict(username='laboperator',password=pw)))['id']
for job in tasks:
    template=ensure('job_templates',job,project=project,inventory=inventory,playbook=job+'.yml',job_type='run')
    role=template['summary_fields']['object_roles']['execute_role']['id']
    api(f'roles/{role}/users/',{'id':user})
    print(job,template['id'])
tokenfile=Path('/root/lab-token')
if not tokenfile.exists():
    cred=base64.b64encode(('laboperator:'+pw).encode()).decode()
    token=api('tokens/',dict(description='Private Command Center',scope='write',application=None),cred)
    tokenfile.write_text(token['token'])
    tokenfile.chmod(0o600)
