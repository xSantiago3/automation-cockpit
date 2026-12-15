"""Whitelist synthetic job fields, never export AWX stdout, environment or credentials."""
import json
from pathlib import Path
from verify import req,templates
rows=[]
for i in range(1,8):
    job=req(f'automations/jobs/{i}')
    if job['name'] not in templates or job['status'] not in {'failed','successful'}:
        raise ValueError(i)
    rows.append({k:job[k] for k in ('name','status','elapsed','id','finished')})
assert len({row['name'] for row in rows if row['status']=='successful'})==6
(Path(__file__).parents[1]/'frontend/src/lab/runs.json').write_text(json.dumps(rows,indent=2)+'\n')
