export type TemplateKind = 'job' | 'workflow';

export interface AutomationTemplate {
  id: number;
  kind: TemplateKind;
  name: string;
  description: string;
  isHealthCheck: boolean;
  sigla: string;
  organization: string | null;
  project: string | null;
  projectId: number | null;
  inventory: string | null;
  inventoryId: number | null;
  totalHosts: number | null;
  playbook: string | null;
  labels: string[];
  lastRun: string | null;
  lastStatus: string | null;
  lastJobId: number | null;
  currentJob: { id: number; status: string } | null;
  nextRun: string | null;
}

export interface TemplatesResponse {
  items: AutomationTemplate[];
  organizations: string[];
  projects: string[];
}

export interface SurveyQuestion {
  variable: string;
  question_name: string;
  question_description?: string;
  type: 'text' | 'textarea' | 'password' | 'integer' | 'float' | 'multiplechoice' | 'multiselect';
  required: boolean;
  default?: string | number;
  choices?: string[];
  min?: number | null;
  max?: number | null;
}

export interface LaunchDetails {
  template: AutomationTemplate;
  hosts: { name: string; enabled: boolean }[];
  hostsTotal: number;
  askLimit: boolean;
  survey: SurveyQuestion[];
  blocking: { passwords: string[] };
  launchEnabled: boolean;
}

export interface JobStatus {
  id: number;
  status: string;
  elapsed: number;
  started: string | null;
  finished: string | null;
}

export const ACTIVE = ['new', 'pending', 'waiting', 'running'];

export function matchesSearch(t: AutomationTemplate, q: string) {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return [t.name, t.description, t.sigla, t.project, t.inventory, t.playbook, ...t.labels].some((v) => v?.toLowerCase().includes(s));
}
