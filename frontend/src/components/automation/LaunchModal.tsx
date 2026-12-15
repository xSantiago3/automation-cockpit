import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ChevronDown, Play, Server, CheckCircle2, ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button, ErrorBox, Field, Input, Modal, Select, StatusBadge } from '../ui';
import { api, apiPost, cn, formatDuration } from '../../lib/utils';
import { ACTIVE, type AutomationTemplate, type JobStatus, type LaunchDetails, type SurveyQuestion } from '../../lib/automation';

type Answers = Record<string, string | string[]>;

function initialAnswers(survey: SurveyQuestion[]): Answers {
  const a: Answers = {};
  for (const q of survey) {
    if (q.type === 'multiselect') a[q.variable] = q.default ? String(q.default).split('\n').filter(Boolean) : [];
    else a[q.variable] = q.default != null ? String(q.default) : '';
  }
  return a;
}

function toExtraVars(survey: SurveyQuestion[], answers: Answers) {
  const vars: Record<string, unknown> = {};
  for (const q of survey) {
    const v = answers[q.variable];
    if (v === '' || (Array.isArray(v) && !v.length)) continue;
    vars[q.variable] = q.type === 'integer' ? parseInt(v as string, 10) : q.type === 'float' ? parseFloat(v as string) : v;
  }
  return vars;
}

const missingRequired = (survey: SurveyQuestion[], a: Answers) =>
  survey.filter((q) => q.required && (a[q.variable] === '' || (Array.isArray(a[q.variable]) && !a[q.variable].length)));

export function LaunchModal({ template, onClose, title = 'Executar Automação', subtitle = 'Confirme os detalhes antes de executar a automação', actionLabel = 'Executar Agora' }: {
  template: AutomationTemplate | null;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  actionLabel?: string;
}) {
  const qc = useQueryClient();
  const open = Boolean(template);
  const details = useQuery({
    queryKey: ['launch-details', template?.kind, template?.id],
    queryFn: () => api<LaunchDetails>(`/api/automations/${template!.kind}/${template!.id}/launch`),
    enabled: open,
  });

  const [answers, setAnswers] = useState<Answers>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showHosts, setShowHosts] = useState(false);
  const [jobId, setJobId] = useState<number | null>(null);

  useEffect(() => {
    if (!details.data) return;
    setAnswers(initialAnswers(details.data.survey));
    setSelected(new Set(details.data.hosts.map((h) => h.name)));
  }, [details.data]);

  useEffect(() => {
    if (!open) {
      setJobId(null);
      setShowHosts(false);
    }
  }, [open]);

  const d = details.data;
  const allSelected = d ? selected.size === d.hosts.length : true;
  const missing = d ? missingRequired(d.survey, answers) : [];

  const run = useMutation({
    mutationFn: () =>
      apiPost<{ jobId: number }>(`/api/automations/${template!.kind}/${template!.id}/launch`, {
        // Só manda `limit` quando o usuário desmarcou algum host e o template aceita.
        limit: d?.askLimit && !allSelected ? [...selected].join(':') : undefined,
        extra_vars: d ? toExtraVars(d.survey, answers) : undefined,
      }),
    onSuccess: (r) => {
      setJobId(r.jobId);
      qc.invalidateQueries({ queryKey: ['automations'] });
      qc.invalidateQueries({ queryKey: ['automations-running'] });
    },
  });

  const job = useQuery({
    queryKey: ['job-status', jobId],
    queryFn: () => api<JobStatus>(`/api/automations/jobs/${jobId}`),
    enabled: jobId != null,
    refetchInterval: (q) => (!q.state.data || ACTIVE.includes(q.state.data.status) ? 3000 : false),
  });

  const blocked = d && (d.blocking.passwords.length > 0 || !d.launchEnabled);
  const canRun = d && !blocked && missing.length === 0 && (!d.askLimit || selected.size > 0) && !run.isPending;

  const hostLabel = useMemo(() => {
    if (!d) return '';
    if (!d.hosts.length) return 'Inventário sem hosts';
    return allSelected ? `Clique para ver os ${d.hostsTotal} servidores que receberão a automação` : `${selected.size} de ${d.hosts.length} servidores selecionados`;
  }, [d, allSelected, selected.size]);

  const footer = jobId ? (
    <Button variant="outline" onClick={onClose}>Fechar</Button>
  ) : (
    <>
      <Button variant="outline" onClick={onClose}>Cancelar</Button>
      <Button onClick={() => run.mutate()} disabled={!canRun}>
        <Play size={16} /> {run.isPending ? 'Executando…' : actionLabel}
      </Button>
    </>
  );

  return (
    <Modal open={open} onClose={onClose} title={title} subtitle={subtitle} icon={<Play size={18} className="text-brand-500" />} footer={footer}>
      {details.isLoading && <div className="text-sm text-muted">Carregando detalhes do template…</div>}
      {details.isError && <ErrorBox error={details.error} />}
      {d && template && (
        <div className="space-y-4">
          <div>
            <h3 className="text-lg font-semibold">{d.template.name}</h3>
            <p className="text-sm text-muted">{d.template.description || 'Sem descrição disponível'}</p>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Organização', d.template.organization],
              ['Projeto', d.template.project],
              ['Inventário', d.template.inventory],
              [d.template.kind === 'job' ? 'Playbook' : 'Tipo', d.template.kind === 'job' ? d.template.playbook : 'Workflow'],
            ].map(([k, v]) => (
              <div key={k} className="min-w-0">
                <div className="text-xs text-muted">{k}</div>
                <div className="truncate rounded-md bg-soft px-2 py-1 text-xs font-medium" title={v ?? ''}>{v || 'N/A'}</div>
              </div>
            ))}
          </div>

          {jobId ? (
            <div className="space-y-3 rounded-lg border border-ok/30 bg-ok/10 p-4">
              <div className="flex items-center gap-2 font-medium text-ok">
                <CheckCircle2 size={18} /> Automação disparada — job #{jobId}
              </div>
              <div className="flex items-center gap-3 text-sm">
                Status: {job.data ? <StatusBadge status={job.data.status} /> : '…'}
                {job.data && !ACTIVE.includes(job.data.status) && <span className="text-muted">Duração: {formatDuration(job.data.elapsed)}</span>}
              </div>
              <Link to="/history" onClick={onClose} className="inline-flex items-center gap-1 text-sm text-brand-600 hover:underline dark:text-brand-300">
                Acompanhar no Histórico <ExternalLink size={14} />
              </Link>
            </div>
          ) : (
            <>
              {d.template.kind === 'job' && (
                <div className="rounded-lg border border-line">
                  <div className="flex items-center justify-between px-4 py-2 text-sm">
                    <span className="flex items-center gap-2 font-medium"><Server size={16} className="text-brand-500" /> Servidores que receberão a automação</span>
                    <span className="rounded-md bg-brand-50 px-2 py-0.5 text-xs text-brand-600 dark:bg-soft dark:text-brand-300">{d.hostsTotal} servidores</span>
                  </div>
                  <button
                    onClick={() => setShowHosts((s) => !s)}
                    disabled={!d.hosts.length}
                    className="flex w-full items-center justify-between border-t border-line px-4 py-2 text-left text-sm text-muted hover:bg-soft"
                  >
                    {hostLabel}
                    <ChevronDown size={16} className={cn('transition-transform', showHosts && 'rotate-180')} />
                  </button>
                  {showHosts && (
                    <div className="max-h-48 space-y-1 overflow-auto border-t border-line px-4 py-2 text-sm">
                      {d.askLimit && (
                        <label className="flex items-center gap-2 pb-1 text-xs text-muted">
                          <input type="checkbox" checked={allSelected} onChange={(e) => setSelected(new Set(e.target.checked ? d.hosts.map((h) => h.name) : []))} />
                          Selecionar todos
                        </label>
                      )}
                      {d.hosts.map((h) => (
                        <label key={h.name} className={cn('flex items-center gap-2', !h.enabled && 'opacity-50')}>
                          {d.askLimit && (
                            <input
                              type="checkbox"
                              checked={selected.has(h.name)}
                              onChange={(e) =>
                                setSelected((s) => {
                                  const n = new Set(s);
                                  if (e.target.checked) n.add(h.name);
                                  else n.delete(h.name);
                                  return n;
                                })
                              }
                            />
                          )}
                          <span className="font-mono text-xs">{h.name}</span>
                          {!h.enabled && <span className="text-xs text-muted">(desabilitado)</span>}
                        </label>
                      ))}
                      {d.hostsTotal > d.hosts.length && <div className="text-xs text-muted">+{d.hostsTotal - d.hosts.length} não listados</div>}
                    </div>
                  )}
                  {!d.askLimit && d.hosts.length > 0 && (
                    <div className="border-t border-line px-4 py-2 text-xs text-muted">
                      Este template não permite escolher hosts no lançamento ("Limit" sem "Prompt on launch"): roda em todo o inventário.
                    </div>
                  )}
                </div>
              )}

              {d.survey.length > 0 && (
                <div className="space-y-3 rounded-lg border border-line p-4">
                  <div className="text-sm font-medium">Parâmetros (survey)</div>
                  {d.survey.map((q) => (
                    <SurveyField key={q.variable} q={q} value={answers[q.variable]} onChange={(v) => setAnswers((a) => ({ ...a, [q.variable]: v }))} />
                  ))}
                </div>
              )}

              {d.blocking.passwords.length > 0 && (
                <ErrorBox error={new Error(`o template pede senhas no lançamento (${d.blocking.passwords.join(', ')}), o que o Command Center não suporta. Salve as credenciais no AWX.`)} />
              )}
              {!d.launchEnabled && <ErrorBox error={new Error('execução desabilitada neste ambiente (AWX_LAUNCH_ENABLED=0).')} />}

              <div className="flex gap-3 rounded-lg border border-warn/40 bg-warn/10 p-4 text-sm">
                <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warn" />
                <div>
                  <div className="font-semibold text-warn">Atenção: execução real</div>
                  <div className="text-muted">Esta automação será executada de verdade pelo AWX no inventário acima. Certifique-se de que é seguro prosseguir.</div>
                </div>
              </div>

              {run.isError && <ErrorBox error={run.error} />}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

function SurveyField({ q, value, onChange }: { q: SurveyQuestion; value: string | string[] | undefined; onChange: (v: string | string[]) => void }) {
  const label = `${q.question_name}${q.required ? ' *' : ''}`;
  const v = value ?? '';
  let input: React.ReactNode;
  if (q.type === 'multiplechoice') {
    input = (
      <Select value={v as string} onChange={(e) => onChange(e.target.value)}>
        <option value="">Selecione…</option>
        {q.choices?.map((c) => <option key={c}>{c}</option>)}
      </Select>
    );
  } else if (q.type === 'multiselect') {
    const arr = Array.isArray(v) ? v : [];
    input = (
      <div className="flex flex-wrap gap-3 text-sm text-fg">
        {q.choices?.map((c) => (
          <label key={c} className="flex items-center gap-1.5">
            <input type="checkbox" checked={arr.includes(c)} onChange={(e) => onChange(e.target.checked ? [...arr, c] : arr.filter((x) => x !== c))} />
            {c}
          </label>
        ))}
      </div>
    );
  } else if (q.type === 'textarea') {
    input = <textarea value={v as string} onChange={(e) => onChange(e.target.value)} rows={3} className="rounded-lg border border-line bg-card p-2 text-sm text-fg outline-none focus:border-brand-500" />;
  } else {
    input = (
      <Input
        type={q.type === 'password' ? 'password' : q.type === 'integer' || q.type === 'float' ? 'number' : 'text'}
        step={q.type === 'float' ? 'any' : undefined}
        min={q.min ?? undefined}
        max={q.max ?? undefined}
        value={v as string}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  return (
    <Field label={label}>
      {input}
      {q.question_description && <span className="text-[11px] text-muted">{q.question_description}</span>}
    </Field>
  );
}
