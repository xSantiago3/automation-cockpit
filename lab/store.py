"""Deploy private, disposable HTTP services in the lab VM only."""
import json
from pathlib import Path
import subprocess
links=json.loads((Path(__file__).parents[1]/'frontend/src/lab/topology.json').read_text())
app="""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import urlopen
from os import environ
class Service(BaseHTTPRequestHandler):
    failed=False
    def do_POST(self):
        if self.path not in ['/fault','/recover']:
            return self.send_error(404)
        Service.failed=self.path=='/fault'
        self.do_GET()
    def do_GET(self):
        ok=not self.failed
        if ok:
            for dep in environ['DEPS'].split():
                try:
                    with urlopen('http://'+dep+'.default.svc.cluster.local:8080/health',timeout=3) as r:
                        ok=ok and r.status==200
                except OSError:
                    ok=False
        self.send_response(200 if ok else 503)
        self.end_headers()
        self.wfile.write(b'healthy' if ok else b'unavailable')
ThreadingHTTPServer(('0.0.0.0',8080),Service).serve_forever()
"""
items=[]
for name,deps in links.items():
    labels=dict(app=name)
    items.append(dict(apiVersion='v1',kind='Service',metadata=dict(name=name),spec=dict(selector=labels,ports=[dict(port=8080)])))
    pod=dict(automountServiceAccountToken=False,containers=[dict(name='api',image='python:3.12-alpine',command=['python','-c',app],env=[dict(name='DEPS',value=' '.join(deps))],securityContext=dict(runAsUser=10001,allowPrivilegeEscalation=False,readOnlyRootFilesystem=True),resources=dict(limits=dict(memory='64Mi',cpu='200m')))])
    items.append(dict(apiVersion='apps/v1',kind='Deployment',metadata=dict(name=name),spec=dict(selector=dict(matchLabels=labels),template=dict(metadata=dict(labels=labels),spec=pod))))
subprocess.run([Path(__file__).resolve().parents[2]/'.vm/shell','sudo kubectl apply -f -'],input=json.dumps(dict(apiVersion='v1',kind='List',items=items)),text=True,check=True)
