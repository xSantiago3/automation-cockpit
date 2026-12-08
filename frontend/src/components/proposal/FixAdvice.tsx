import { AlertTriangle, Bot, CheckCircle2, ExternalLink, Wrench } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card } from '../ui';
import { cn } from '../../lib/utils';
import { fmtMin, nf } from '../../lib/journey';

export interface Fix {
  signals: { codes: string[]; stages: string[] };
  items: {
    id: string;
    title: string;
    cause: string;
    steps: string[];
    status: 'stuck' | 'passed' | 'resolved';
    resolvedAt: string | null;
    robot: { label: string; tag: string; lastActionAt: string | null; silentHours: number | null; openIncidents: number | null; stalled: boolean } | null;
    problem: { number: string; title: string; state: string; knownError: boolean; workaround: string; cause: string; fix: string; url: string } | null;
  }[];
  history: { key: string; resolved: number; automatedPct: number | null; medianMin: number | null; resolutions: { text: string; count: number; examples: string[] }[]; problems: string[] }[];
}

const brt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const silent = (h: number | null) => (h == null ? 'nenhuma ação em 60 dias' : h >= 48 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h`);

const STATUS = {
  stuck: { label: 'Travada nesta etapa', cls: 'border-bad/30 bg-bad/10 text-bad' },
  resolved: { label: 'Já destravou', cls: 'border-ok/30 bg-ok/10 text-ok' },
  passed: { label: 'Proposta já passou desta etapa', cls: 'border-line bg-soft text-muted' },
};

/** "Como destravar": correção catalogada + histórico real do ServiceNow + PRB + saúde do robô. */
export function FixAdvice({ fix, stage }: { fix: Fix | null | undefined; stage?: string }) {
  if (!fix) return null;
  const empty = !fix.items.length && !fix.history.length;
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold">
          <Wrench size={16} className="text-brand-500" /> Como destravar
        </h3>
        {(fix.signals.codes.length > 0 || fix.signals.stages.length > 0) && (
          <span className="text-xs text-muted">
            com base em {[...fix.signals.codes, ...fix.signals.stages].join(' · ')}
          </span>
        )}
      </div>

      {empty && (
        <p className="mt-2 text-sm text-muted">
          Nenhuma correção catalogada nem histórico de incidentes resolvidos para {stage ? <b className="text-fg">{stage}</b> : 'esta etapa'}. Para cadastrar a solução conhecida, inclua a etapa ou o código de erro em{' '}
          <code className="rounded bg-soft px-1">backend/config/fixes.json</code>.
        </p>
      )}

      <div className="mt-3 space-y-4">
        {fix.items.map((f) => {
          const st = STATUS[f.status];
          return (
            <div key={f.id} className="rounded-lg border border-line p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="font-semibold">{f.title}</div>
                <span className={cn('rounded-md border px-2 py-0.5 text-xs font-medium', st.cls)}>
                  {st.label}
                  {f.status === 'resolved' && f.resolvedAt && ` em ${brt(f.resolvedAt)}`}
                </span>
              </div>
              {f.cause && <p className="mt-1 text-sm text-muted">{f.cause}</p>}

              {f.robot && (
                <div className={cn('mt-3 flex items-start gap-2 rounded-lg border p-3 text-sm', f.robot.stalled ? 'border-warn/40 bg-warn/10' : 'border-line bg-soft')}>
                  {f.robot.stalled ? <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warn" /> : <Bot size={16} className="mt-0.5 shrink-0 text-brand-500" />}
                  <div>
                    {f.robot.stalled ? (
                      <>
                        <b>{f.robot.label} parado</b>: sem atuar há {silent(f.robot.silentHours)}
                        {f.robot.lastActionAt && ` (última ação em ${brt(f.robot.lastActionAt)})`}
                        {f.robot.openIncidents != null && ` · ${nf(f.robot.openIncidents)} incidente(s) deste erro aguardando`}. A correção precisa ser aplicada manualmente até o robô voltar.
                      </>
                    ) : (
                      <>
                        <b>{f.robot.label}</b> ativo (última ação em {brt(f.robot.lastActionAt)}). Normalmente aplica esta correção sozinho.
                      </>
                    )}
                  </div>
                </div>
              )}

              <div className="mt-3 text-xs font-semibold uppercase tracking-wide text-muted">Passos</div>
              <ol className="mt-1.5 space-y-1.5">
                {f.steps.map((s, i) => (
                  <li key={i} className="flex gap-2.5 text-sm">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[11px] font-semibold text-brand-600 dark:bg-soft dark:text-brand-300">{i + 1}</span>
                    <span>{s}</span>
                  </li>
                ))}
              </ol>

              {f.problem && (
                <div className="mt-3 rounded-lg bg-soft p-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <a href={f.problem.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono font-semibold text-brand-600 hover:underline dark:text-brand-300">
                      {f.problem.number} <ExternalLink size={10} />
                    </a>
                    <span className="text-muted">{f.problem.state}{f.problem.knownError && ' · erro conhecido'}</span>
                  </div>
                  {f.problem.workaround && (
                    <div className="mt-1.5">
                      <span className="font-medium">Contorno registrado: </span>
                      <span className="whitespace-pre-line font-mono">{f.problem.workaround.replace(/\r/g, '').replace(/\n{2,}/g, '\n')}</span>
                    </div>
                  )}
                  {f.problem.fix && <div className="mt-1"><span className="font-medium">Correção: </span>{f.problem.fix}</div>}
                </div>
              )}
            </div>
          );
        })}

        {fix.history.map((h) => (
          <div key={h.key}>
            <div className="text-xs font-semibold uppercase tracking-wide text-muted">Como foi resolvido antes · {h.key} (90 dias)</div>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <span><b>{nf(h.resolved)}</b>{h.resolved >= 400 ? '+' : ''} incidentes resolvidos</span>
              {h.automatedPct != null && <span><b>{h.automatedPct}%</b> pela automação</span>}
              {h.medianMin != null && <span>tempo típico <b>{fmtMin(h.medianMin)}</b></span>}
            </div>
            <ul className="mt-2 space-y-2">
              {h.resolutions.map((g, i) => {
                const pct = Math.round((100 * g.count) / Math.max(1, h.resolved));
                return (
                  <li key={i} className="text-sm">
                    <div className="flex items-start gap-2">
                      {i === 0 ? <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-ok" /> : <span className="w-[15px] shrink-0" />}
                      <div className="min-w-0 flex-1">
                        <div className="whitespace-pre-line">{g.text}</div>
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-muted">
                          <div className="h-1.5 w-24 overflow-hidden rounded-full bg-soft">
                            <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.max(3, pct)}%` }} />
                          </div>
                          {nf(g.count)} caso(s) · {pct}%
                          {g.examples.map((n) => (
                            <Link key={n} to={`/automation-work?inc=${n}`} className="font-mono hover:text-brand-600">
                              {n}
                            </Link>
                          ))}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </Card>
  );
}
