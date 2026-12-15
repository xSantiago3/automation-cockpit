"""Forward only new private AWX jobs. Never retry a dispatch whose outcome is uncertain."""
from pathlib import Path
import json,os,sqlite3,subprocess,time,urllib.request
from http.client import HTTPException
base=Path(__file__).resolve().parents[2]
db=sqlite3.connect(base/'.vm/events.sqlite')
db.execute('create table if not exists events(id integer primary key, job text, state text, delivery text)')
def jobs():
    req=urllib.request.Request('http://127.0.0.1:18449/api/v2/jobs/?order_by=-id&page_size=100',headers={'Authorization':'Bearer '+os.environ['AWX_TOKEN']})
    with urllib.request.urlopen(req,timeout=6) as r:
        return json.load(r)['results']
def record(job,enabled):
    if job['status'] not in {'successful','failed','error','canceled'}: return
    event=(job['id'],job['name'],job['status'])
    with db:
        if not db.execute('insert or ignore into events values(?,?,?,?)',(*event,'reserved' if enabled else 'preview')).rowcount: return
    if not enabled: return
    try:
        result=subprocess.run(['docker','exec','-i','jarvis-evolution-1','node','--input-type=module','-',*map(str,event),os.environ['LAB_PERSONAL_SUFFIX'],os.environ['LAB_SENDER_SUFFIX']],input=(base/'automation-cockpit/lab/notify.mjs').read_bytes(),timeout=28,capture_output=True)
        state='accepted' if result.returncode==0 and result.stdout.strip()==b'accepted' else 'unconfirmed'
    except (OSError,subprocess.TimeoutExpired): state='unconfirmed'
    with db:db.execute('update events set delivery=? where id=?',(state,event[0]))
    print('Job',event[0],state,flush=True)
if __name__=='__main__':
    enabled=os.getenv('LAB_ALERTS')=='1' and bool(os.getenv('LAB_PERSONAL_SUFFIX')) and bool(os.getenv('LAB_SENDER_SUFFIX'))
    # Establish the initial watermark with delivery disabled. Do not replay old jobs.
    initialized=False
    while True:
        try:
            items=jobs()
            for job in reversed(items):record(job,enabled and initialized)
            initialized=True
        except (OSError,ValueError,KeyError,HTTPException): print('Unable to read jobs',flush=True)
        time.sleep(12)
