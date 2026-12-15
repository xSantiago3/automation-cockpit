"""Exercise the isolated demo only. The private server needs to be running."""
import requests, pathlib,sys,time,subprocess
url='http://127.0.0.1:18450'
s=requests.Session()
s.auth=('admin',pathlib.Path('.vm/access').read_text().strip())
s.headers.update(Origin=url)
def req(path,data=None):
 r=s.request('GET' if data==None else 'POST',url+'/api/'+path,json=data)
 if not r.ok: print(r.status_code,r.text[:230])
 r.raise_for_status()
 return r.json()
assert requests.get(url+'/api/automations').status_code==401
print(req('health/integrations')['awx'])
templates={i['name']:i['id'] for i in req('automations')['items']}
print(templates)
def fault(id,path='fault'):
 print(id,path,subprocess.check_output(['.vm/shell',f'curl -s -X POST http://$(sudo kubectl get svc {id} -o jsonpath="{{.spec.clusterIP}}"):8080/{path} -w " %{{http_code}}"']).decode())
def launch(name):
 job=req('automations/job/'+str(templates[name])+'/launch',{})['jobId']
 last=''
 for i in range(100):
  time.sleep(2)
  res=req('automations/jobs/'+str(job))
  if res['status']!=last: print(job,res['status'],res['elapsed'],flush=True)
  last=res['status']
  if last in ['failed','successful','error','canceled']:return last
 raise TimeoutError
if 'test' in sys.argv:
 fault('payments')
 assert launch('restore_pool')=='successful'
if 'negative' in sys.argv:
 fault('redis')
 assert launch('restore_pool')=='failed'
 assert launch('restore_cache')=='successful'
if 'all' in sys.argv:
 for target,name in [('orders','resize'),('gateway','rollback'),('postgres','restore_index'),('queue','scale_workers')]:
  fault(target)
  assert launch(name)=='successful'
