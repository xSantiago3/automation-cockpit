import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  BarChart3,
  Bot,
  FileSearch,
  FileBarChart,
  Gauge,
  HeartPulse,
  History,
  LayoutGrid,
  MessageSquare,
  Play,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

export interface PageRoute {
  path: string;
  label: string;
  title: string;
  subtitle: string;
  icon: LucideIcon;
  ready?: boolean;
  /** Motivo exibido quando a tela está desativada (menu cinza, não navegável). */
  disabled?: string;
  /** Mostra o filtro global de clientes (company do ServiceNow) no header. */
  clientFilter?: boolean;
}

export interface NavGroup {
  label: string;
  icon: LucideIcon;
  children: PageRoute[];
}

export type NavItem = PageRoute | NavGroup;

export const isGroup = (i: NavItem): i is NavGroup => 'children' in i;

export const NAV: NavItem[] = [
  {
    path: '/availability-map',
    label: 'Mapa de Disponibilidade',
    title: 'Mapa de Disponibilidade',
    subtitle: 'Disponibilidade mensal por cliente, com base nos incidentes do ServiceNow marcados com indisponibilidade parcial ou total',
    icon: ShieldCheck,
    clientFilter: true,
  },
  {
    label: 'Indicadores de governança',
    icon: BarChart3,
    children: [
      {
        path: '/automation-work',
        label: 'Trabalho das Automações',
        title: 'Trabalho das Automações',
        subtitle: 'Tudo o que os robôs fizeram nos incidentes do ServiceNow, com o fluxo de cada atendimento',
        icon: Sparkles,
        clientFilter: true,
      },
      {
        path: '/automations-report',
        label: 'Relatório de automações',
        title: 'Relatório de automações',
        subtitle: 'Métricas de execuções de automação a partir do AWX',
        icon: LayoutGrid,
      },
      {
        path: '/automations-report-new',
        label: 'Relatório de automações (Novo)',
        title: 'Relatório de automações (Novo)',
        subtitle: 'Métricas de execuções de automação a partir do Dynatrace Metrics API',
        icon: FileBarChart,
        clientFilter: true,
      },
      {
        path: '/mttr-priority',
        label: 'Eficiência operacional',
        title: 'Eficiência operacional',
        subtitle: 'Análise comparativa do MTTR por mês, prioridade e grupo de atribuição, com base nos incidentes do ServiceNow',
        icon: Gauge,
        clientFilter: true,
      },
    ],
  },
  {
    path: '/health-check',
    label: 'Health Check',
    title: 'Health Check',
    subtitle: 'Verificações de saúde dos sistemas',
    icon: HeartPulse,
    disabled: 'Desativado: o Health Check será um agente separado e o Command Center vai consumir o endpoint dele.',
  },
  {
    path: '/automations',
    label: 'Tarefas Automatizadas',
    title: 'Tarefas Automatizadas',
    subtitle: 'Gerencie e execute job templates do AWX de forma dinâmica e filtrável',
    icon: Play,
  },
  {
    path: '/agent-chat',
    label: 'Chat do Agente',
    title: 'Agente Conversacional',
    subtitle: 'Converse com o agente para consultar problemas, alertas e status do ambiente',
    icon: MessageSquare,
  },
  {
    path: '/agent-health-check',
    label: 'Consulta de Sigla (Agente)',
    title: 'Consulta de Sigla (Agente)',
    subtitle: 'Consulte a saúde de uma sigla específica ou veja o ranking geral de status',
    icon: Bot,
  },
  {
    path: '/proposal',
    label: 'Consulta de Proposta',
    title: 'Consulta de Proposta',
    subtitle: 'Onde a proposta está parada e por quê: workflow, jornada no Dynatrace e incidentes do ServiceNow',
    icon: FileSearch,
  },
  {
    path: '/history',
    label: 'Histórico',
    title: 'Histórico',
    subtitle: 'Histórico de execuções das automações',
    icon: History,
    ready: true,
  },
];

export const ALL_PAGES: PageRoute[] = NAV.flatMap((i) => (isGroup(i) ? i.children : [i]));

export const FALLBACK_ICON = Activity;
