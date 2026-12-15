"""Read-only synthetic dataset for the private ServiceNow and Dynatrace report clients."""
import json,re
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse,parse_qs
from datetime import datetime,timedelta,timezone
base=Path(__file__).resolve().parents[1]/'frontend/src/lab'
records=json.loads((base/'evidence.json').read_text())
runs=json.loads((base/'runs.json').read_text())
client='Loja • Simulação'
def incidents():
    now=datetime.now(timezone.utc)
    for i,record in enumerate(records):
        ticket=record['ticket']
        time=now-timedelta(hours=i+1)
        end=time+timedelta(minutes=i+2)
        values=dict(sys_id=ticket['number'],number=ticket['number'],company=client,assignment_group='SRE Lab',priority='1',state='6',active='false',u_availability='total_unavailability',u_offender=ticket['ci'],category='Software',short_description=ticket['short_description'],description=ticket['description'],opened_at=time.strftime('%Y-%m-%d %H:%M:%S'),resolved_at=end.strftime('%Y-%m-%d %H:%M:%S'))
        yield values
def response(path,q):
    if path=='/api/now/stats/incident':
        key=q.get('sysparm_group_by','company')
        if key not in ('assignment_group','company','priority'):return {'result':[]}
        return {'result':[{'stats':{'count':str(len(records))},'groupby_fields':[dict(field=key,value=next(incidents())[key],display_value=next(incidents())[key])]}]}
    if path=='/api/now/table/incident':
        rows=list(incidents())
        expr=q.get('sysparm_query','')
        for op,date in re.findall(r'opened_at(>=|<)([\d: -]+)',expr):
            rows=[r for r in rows if (r['opened_at']>=date)==(op=='>=')]
        if q.get('sysparm_display_value')=='all':
            rows=[{k:dict(value=v,display_value=v) for k,v in r.items()} for r in rows]
        return {'result':rows[:int(q.get('sysparm_limit','100'))]}
    if path=='/api/v2/problems':return {'totalCount':0,'problems':[]}
    if path=='/api/v2/metrics':return {'totalCount':2}
    if path=='/api/v2/metrics/query':
        selector=q.get('metricSelector','')
        by_template='splitBy("template")' in selector
        groups={}
        for job in runs:
            if 'eq("template"' in selector and f'eq("template","{job["name"]}")' not in selector:continue
            key=job['name'] if by_template else job['status']
            if 'duration' in selector:key='duration'
            groups.setdefault(key,[]).append(job)
        data=[]
        for key,items in groups.items():
            dim={'template':key} if by_template else {'status':key,'sigla':client}
            value=len(items) if key!='duration' else sum(j['elapsed'] for j in items)/len(items)
            data.append(dict(dimensionMap=dim,timestamps=[int(datetime.now(timezone.utc).timestamp()*1000)],values=[value]))
        return {'result':[dict(metricId=selector,data=data)]}
    if path=='/nav_to.do':
        return next((r for r in incidents() if r['number'] in q.get('uri','')),None)
    return None
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        u=urlparse(self.path)
        data=response(u.path,{k:v[0] for k,v in parse_qs(u.query).items()})
        if data is None:return self.send_error(404)
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.end_headers()
        self.wfile.write(json.dumps(data,ensure_ascii=False).encode())
    def log_message(self,*args):pass
if __name__=='__main__':ThreadingHTTPServer(('127.0.0.1',18451),Handler).serve_forever()
