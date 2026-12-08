import { ExternalLink, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ErrorBox, Modal } from './ui';
import { api } from '../lib/utils';

export interface IncidentRow {
  number: string;
  url: string;
  description: string;
  priority: string;
  client: string;
  group: string;
  category: string;
  offender: string;
  state: string;
  openedAt: string | null;
  impactStart: string | null;
  impactEnd: string | null;
  resolvedAt: string | null;
  durationMin: number | null;
  resolvedBy: string;
  automated: boolean;
  firstCall: boolean;
  reassignments: number;
}

export const brt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium' }) : '—');

export function longDuration(min: number | null) {
  if (min == null) return '—';
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  return [d && `${d}d`, h && `${h}h`, `${m}min`].filter(Boolean).join(' ');
}

/** Modal com a lista de incidentes que formam uma métrica (card ou barra clicada). */
export function IncidentListModal({ open, onClose, title, subtitle, url, params }: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  url: string;
  params: Record<string, string | number | undefined>;
}) {
  const q = useQuery({ queryKey: ['incident-list', url, params], queryFn: () => api<IncidentRow[]>(url, params), enabled: open });
  return (
    <Modal open={open} onClose={onClose} wide title={title} subtitle={subtitle}>
      {q.isLoading && <div className="text-sm text-muted">Carregando incidentes…</div>}
      {q.isError && <ErrorBox error={q.error} />}
      {q.data && (
        <>
          <div className="mb-2 text-xs text-muted">Mostrando {q.data.length} incidente(s), ordenados pela duração.</div>
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full text-xs">
              <thead className="bg-soft text-left text-muted">
                <tr>
                  {['Número', 'Descrição', 'Cliente', 'Prioridade', 'Grupo de Atribuição', 'Aberto em', 'Início do Impacto', 'Fim do Impacto', 'Resolvido em', 'Duração'].map((h) => (
                    <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {q.data.map((i) => (
                  <tr key={i.number} className="border-t border-line">
                    <td className="px-3 py-2">
                      <a href={i.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-600 hover:underline dark:text-brand-300">
                        {i.number} <ExternalLink size={11} />
                      </a>
                      <Link to={`/automation-work?inc=${i.number}`} className="mt-0.5 flex items-center gap-1 whitespace-nowrap text-[11px] text-muted hover:text-brand-600" title="Ver o fluxo do atendimento">
                        <Sparkles size={10} /> ver fluxo
                      </Link>
                    </td>
                    <td className="max-w-72 truncate px-3 py-2" title={i.description}>{i.description}</td>
                    <td className="whitespace-nowrap px-3 py-2">{i.client}</td>
                    <td className="whitespace-nowrap px-3 py-2">{i.priority}</td>
                    <td className="whitespace-nowrap px-3 py-2">{i.group}</td>
                    <td className="whitespace-nowrap px-3 py-2">{brt(i.openedAt)}</td>
                    <td className="whitespace-nowrap px-3 py-2">{brt(i.impactStart)}</td>
                    <td className="whitespace-nowrap px-3 py-2">{brt(i.impactEnd)}</td>
                    <td className="whitespace-nowrap px-3 py-2">{brt(i.resolvedAt)}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-semibold">{longDuration(i.durationMin)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  );
}
