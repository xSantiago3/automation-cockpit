"""Build a read-only incident and remediation bundle using both agents' offline checks."""
from pathlib import Path
import subprocess,sys,json
root=Path(__file__).resolve().parents[2]
sys.path.extend([str(root/'aiops-rca-agent/src'),str(root/'aiops-self-healing')])
from rca_agent.models import IncidentContext, Diagnosis, CausalStep
from rca_agent.eval_rules import evaluate
from app.schemas.card import ChangeItem
from app.graph.aplicar import aplicar_mudancas
src=root/'automation-cockpit/frontend/src/lab'
cases=json.loads(subprocess.check_output(['node','--experimental-strip-types','--input-type=module','-e',"import {cases} from './engine.ts';console.log(JSON.stringify(cases))"],cwd=src))
bundle=[]
for i,(service,pt,en,signal,key,before,after,error,latency,job) in enumerate(cases):
    ticket=IncidentContext(number=f'INC{1001042+i}',ci=service,short_description=pt,description=signal)
    observed=f'{key}={before}'
    expected=f'{key}={after}'
    diagnosis=Diagnosis(hypothesis=f'{service} · {signal}',origem='heuristica',metrics={'errors':f'{error}%','p95':f'{latency} ms'},drilldown=[CausalStep(camada='Sinal',detalhe=f'{signal} · p95 {latency} ms'),CausalStep(camada='Config',detalhe=observed)],recommended_actions=[expected])
    findings=evaluate(diagnosis,{'service_health':True})
    if findings: raise ValueError(findings)
    change=ChangeItem(path=service+'/lab.conf',before_verbatim=observed,line_start=1,line_end=1,after=expected)
    corrected=aplicar_mudancas(observed+'\n',[change])
    if corrected.strip()!=expected: raise ValueError(service)
    bundle.append(dict(ticket=ticket.model_dump(exclude_none=True),diagnosis=diagnosis.model_dump(include={'hypothesis','metrics','drilldown','recommended_actions'}),diff=f'- {observed}\n+ {corrected.strip()}',playbook=job))
(src/'evidence.json').write_text(json.dumps(bundle,ensure_ascii=False,indent=2)+'\n')
print(len(bundle),'checked')
