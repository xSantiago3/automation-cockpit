import { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  CheckCheck,
  CircleCheck,
  Copy,
  Database,
  Eye,
  FileSearch,
  Flag,
  Inbox,
  Link2,
  Lock,
  MessageSquare,
  Radar,
  Search,
  Sparkles,
  Tags,
  User,
  UserCheck,
  Users,
  Wrench,
  XCircle,
  type LucideIcon,
} from 'lucide-react';

export type StepStatus = 'success' | 'checked' | 'failed' | 'info';
export type Kind = 'robot' | 'human' | 'system';

export interface Step {
  at: string;
  offsetMs: number;
  durationMs: number;
  kind: Kind;
  stage: string;
  title: string;
  subtitle?: string;
  actor: string;
  icon: string;
  status: StepStatus;
  text?: string;
  code?: string | null;
  score?: string | null;
  minutesSaved?: number;
  minutesEach?: number;
}

export interface Journey {
  incident: {
    number: string;
    url: string;
    description: string;
    client: string;
    group: string;
    category: string;
    priority: string;
    state: string;
    contactType: string;
    openedAt: string;
    resolvedAt: string | null;
    resolvedBy: string;
    automated: boolean;
  };
  summary: {
    totalMs: number;
    resolved: boolean;
    steps: number;
    robotActions: number;
    robots: number;
    humanActions: number;
    endToEnd: boolean;
    minutesSaved: number;
    baseline: { medianMin: number; sample: number; category: string; month: string } | null;
  };
  steps: Step[];
  stages: string[];
}

export interface Showcase {
  from: string;
  to: string;
  days: number;
  truncated: boolean;
  kpis: { actions: number; incidents: number; robots: number; resolvedByAutomation: number; minutesSaved: number; hoursSaved: number; perDay: number };
  robots: { key: string; label: string; stage: string; icon: string; desc: string; minutesEach: number; actions: number; incidents: number; success: number; checked: number; failed: number; logged: number; minutesSaved: number }[];
  stages: string[];
  series: Record<string, number | string>[];
  clients: { client: string; actions: number; incidents: number }[];
  feed: { number: string; client: string; at: string; robot: string; stage: string; icon: string; status: StepStatus; summary: string }[];
  highlights: { number: string; description: string; client: string; at: string; actions: number }[];
}

export interface SearchHit {
  number: string;
  description: string;
  client: string;
  state: string;
  openedAt: string;
  automated: boolean;
}

export const STAGES = ['Detecção', 'Triagem', 'Diagnóstico', 'Comunicação', 'Resolução', 'Encerramento'];

/** Cor CSS do estágio (para HTML; em SVG use useChartColors().st1..st6). */
export const stageVar = (stage: string) => `var(--color-stage-${Math.max(0, STAGES.indexOf(stage)) + 1})`;
export const stageKey = (stage: string) => `st${Math.max(0, STAGES.indexOf(stage)) + 1}` as 'st1';

const ICONS: Record<string, LucideIcon> = {
  radar: Radar,
  copy: Copy,
  tags: Tags,
  search: Search,
  'file-search': FileSearch,
  link: Link2,
  eye: Eye,
  wrench: Wrench,
  'x-circle': XCircle,
  database: Database,
  sparkles: Sparkles,
  'check-check': CheckCheck,
  bot: Bot,
  inbox: Inbox,
  activity: Activity,
  'user-check': UserCheck,
  users: Users,
  flag: Flag,
  'circle-check': CircleCheck,
  lock: Lock,
  'message-square': MessageSquare,
  user: User,
};
export const iconOf = (name: string): LucideIcon => ICONS[name] ?? Bot;

export const STATUS_LABEL: Record<StepStatus, { label: string; cls: string }> = {
  success: { label: 'Sucesso', cls: 'bg-ok/10 text-ok border-ok/30' },
  checked: { label: 'Verificado', cls: 'bg-brand-50 text-brand-600 border-brand-200 dark:bg-soft dark:text-brand-300 dark:border-line' },
  failed: { label: 'Falha', cls: 'bg-bad/10 text-bad border-bad/30' },
  info: { label: 'Registro', cls: 'bg-soft text-muted border-line' },
};

/** ms -> "45s" / "3min 02s" / "2h 05min" / "7d 2h". */
export function fmtMs(ms: number) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}min ${String(s % 60).padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${String(m % 60).padStart(2, '0')}min`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

export function fmtMin(min: number) {
  if (min < 60) return `${min}min`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h}h ${String(min % 60).padStart(2, '0')}min` : `${Math.floor(h / 24)}d ${h % 24}h`;
}

export const nf = (n: number, d = 0) => n.toLocaleString('pt-BR', { maximumFractionDigits: d, minimumFractionDigits: d });

export function ago(iso: string) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return 'agora';
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  return `há ${Math.floor(s / 86400)} d`;
}

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Contador animado (count-up) até `target`. */
export function useCountUp(target: number, ms = 1200) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (reduced()) {
      setV(target);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / ms);
      setV(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}
