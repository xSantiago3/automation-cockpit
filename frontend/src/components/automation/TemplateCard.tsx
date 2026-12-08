import { Activity, CalendarClock, Clock, Loader2, Maximize2 } from 'lucide-react';
import { StatusBadge } from '../ui';
import { cn, formatDate, formatDateTime } from '../../lib/utils';
import type { AutomationTemplate } from '../../lib/automation';

function Chip({ children }: { children: React.ReactNode }) {
  return <span className="max-w-full truncate rounded-md border border-line bg-soft px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-muted">{children}</span>;
}

/** Texto com URLs clicáveis (ex.: link do runbook na descrição do template). */
export function Linkified({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s)]+)/g);
  return (
    <>
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-brand-600 hover:underline dark:text-brand-300">
            {p}
          </a>
        ) : (
          p
        ),
      )}
    </>
  );
}

export function TemplateCard({ t, onOpen, kindLabel, showSchedule }: { t: AutomationTemplate; onOpen: () => void; kindLabel?: string; showSchedule?: boolean }) {
  const running = Boolean(t.currentJob);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      className={cn(
        'group flex h-full cursor-pointer flex-col gap-3 rounded-xl border bg-card p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md',
        running ? 'border-warn/50' : 'border-line',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Activity size={16} className="shrink-0 text-brand-500" />
          <span className="truncate font-semibold" title={t.name}>{t.name}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2 text-xs text-muted">
          {running && <Loader2 size={14} className="animate-spin text-warn" />}
          <span>ID: {t.id}</span>
          <Maximize2 size={14} className="transition group-hover:text-brand-500" />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {kindLabel && <span className="rounded-md bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-600 dark:bg-soft dark:text-brand-300">{kindLabel}</span>}
        {t.organization && <Chip>{t.organization}</Chip>}
        {t.sigla !== 'N/A' && <Chip>{t.sigla}</Chip>}
        {t.labels.map((l) => <Chip key={l}>{l}</Chip>)}
        {running ? <StatusBadge status="running" /> : t.lastStatus && <StatusBadge status={t.lastStatus} />}
      </div>

      <p className="line-clamp-2 min-h-[2.5rem] break-words text-sm text-muted">
        {t.description ? <Linkified text={t.description} /> : 'Sem descrição disponível'}
      </p>

      <div className="mt-auto grid grid-cols-2 gap-2 border-t border-line pt-3 text-xs text-muted">
        <span className="truncate" title={t.project ?? ''}>Projeto: <span className="text-fg">{t.project ?? '—'}</span></span>
        <span className="truncate" title={t.inventory ?? ''}>Inventário: <span className="text-fg">{t.inventory ?? '—'}</span></span>
        <span className="flex items-center gap-1">
          <Clock size={12} /> Última: <span className="text-fg">{showSchedule ? formatDateTime(t.lastRun) : formatDate(t.lastRun)}</span>
        </span>
        {showSchedule && (
          <span className="flex items-center gap-1">
            <CalendarClock size={12} /> Próxima: <span className="text-fg">{t.nextRun ? formatDateTime(t.nextRun) : 'sem agenda'}</span>
          </span>
        )}
      </div>
    </div>
  );
}
