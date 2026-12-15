# Command Center

Painel de operações que junta, numa tela só, o que está espalhado entre o **ServiceNow**, o **AWX/AAP** e o **Dynatrace**: disponibilidade por cliente, o trabalho dos robôs nos incidentes, a eficiência do atendimento (MTTR), a execução de automações e um **agente conversacional** (LLM) que consulta essas fontes por você.

- **Backend:** Node.js + Express 5 (TypeScript), sem banco de dados. Lê as APIs em tempo real e guarda um cache curto em memória.
- **Frontend:** React 19 + Vite 6, Tailwind CSS 4, TanStack Query, Recharts.
- **Interface:** em português do Brasil, com tema claro e escuro.

## Telas

| Tela | O que mostra | Fontes |
|---|---|---|
| Mapa de Disponibilidade | Disponibilidade mensal por cliente, a partir dos incidentes marcados com indisponibilidade parcial ou total, respeitando o horário de operação de cada cliente | ServiceNow |
| Trabalho das Automações | O que os robôs fizeram nos incidentes (work notes com tag), o fluxo de cada atendimento e o tempo de analista economizado | ServiceNow |
| Relatório de automações | Execuções de job templates: volume, sucesso e duração | AWX |
| Relatório de automações (Novo) | As mesmas métricas, lidas de métricas customizadas | Dynatrace |
| Eficiência operacional | MTTR por mês, prioridade e grupo de atribuição | ServiceNow |
| Tarefas Automatizadas | Lista de job templates do AWX, com disparo opcional (`AWX_LAUNCH_ENABLED`) | AWX |
| Chat do Agente | Perguntas em linguagem natural; o agente chama ferramentas (incidentes, mudanças, problems, automações) e responde com evidência | LLM + todas |
| Consulta de Sigla | Saúde de um cliente (incidentes, disponibilidade, MTTR, health checks, problems) com regras fixas, sem LLM | todas |
| Consulta de Proposta | Onde uma proposta está parada e por quê: fase no workflow, erros da jornada e incidentes relacionados, com sugestão de correção | Dynatrace + ServiceNow |
| Histórico | Histórico de execuções das automações | AWX |

## Como rodar

Requer Node.js 20+.

```bash
npm install
cp backend/.env.example backend/.env   # preencha as integrações que for usar
npm run dev                            # API em :3001 e interface em :5173
```

- **Build de produção:** `npm run build` e depois `npm start`. O backend serve o frontend já compilado.
- **Integrações opcionais:** cada uma é independente. Sem configuração, a tela correspondente avisa o que falta, e `/api/health` mostra o estado de cada integração.

## Configuração (`backend/.env`)

| Variável | Para quê |
|---|---|
| `SNOW_URL` + `SNOW_OAUTH_CLIENT_ID`/`SNOW_OAUTH_CLIENT_SECRET` (ou `SNOW_TOKEN`, ou `SNOW_USER`/`SNOW_PASSWORD`) | ServiceNow (somente leitura) |
| `AWX_URL`, `AWX_TOKEN`, `AWX_LAUNCH_ENABLED` | AWX/AAP; `0` deixa o cockpit só leitura |
| `DT_TOKEN`, `DT_<ID>_URL`, `DT_<ID>_CLIENTS` | Um tenant Dynatrace por cliente (descobertos pelo prefixo `DT_`) |
| `DT_AUTOMATION_METRIC`, `DT_AUTOMATION_DURATION_METRIC` | Métricas customizadas do relatório novo |
| `DT_WORKFLOW_APP` | App do Dynatrace aberta pelo link da Consulta de Proposta (opcional) |
| `ROBOT_NOTE_TAG` | Tag que identifica as work notes dos robôs: `[<tag>][RPA][<robô>]…` |
| `HC_PATTERN`, `SNOW_AUTOMATION_RESOLVER` | Como reconhecer health checks e fechamentos automatizados |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_API_VERSION` | Qualquer API compatível com Chat Completions (OpenAI, Azure OpenAI, gateways) |

Os catálogos em `backend/config/` são relidos a cada consulta, sem reiniciar:

- **`robots.json`:** os robôs, com estágio, ícone e minutos economizados por ação.
- **`fixes.json`:** correções conhecidas por código de erro ou etapa.
- **`availability.json`:** horário de operação por cliente e limites de cor.

Os valores que vêm no repositório são exemplos fictícios.

### Campos do ServiceNow

Além dos campos padrão do incidente, o Mapa de Disponibilidade e a Eficiência operacional usam estes campos customizados:

- **`u_availability`:** `partial_unavailability` ou `total_unavailability`;
- **`u_unavailability_start_time` / `u_unavailability_end_time`:** início e fim da indisponibilidade;
- **`u_offender`:** o componente causador.

A jornada do incidente usa também `u_support_type`. Sem esses campos, as demais telas funcionam normalmente.

### Eventos da Consulta de Proposta (Dynatrace)

A Consulta de Proposta lê *business events* (`fetch bizevents`) do tenant do cliente. O formato abaixo é deste projeto: publique os eventos assim, ou ajuste as consultas em `backend/src/services/proposal.ts`.

- **Eventos da jornada** (qualquer `event.type`), um por passo da proposta nos sistemas:

  | Campo | Conteúdo |
  |---|---|
  | `journey.proposal` | Número da proposta (obrigatório em todos os eventos) |
  | `journey.phase` | Macrofase (vazio = "Geral") |
  | `journey.step` / `journey.milestone` | Etapa dentro da macrofase, ou o marco quando não há etapa |
  | `journey.status_code` | Código HTTP da chamada; `>= 400` conta como erro |
  | `journey.result` | `success` ou a descrição da falha |
  | `journey.action`, `journey.message` | Ação executada e mensagem de retorno |
  | `journey.from_stage`, `journey.to_stage` | Fases de origem e destino num avanço |
  | `journey.polling` | `true` em consultas repetitivas: ficam fora da linha do tempo e são contadas à parte |

- **`workflow.stage_advanced`:** um avanço de fase, com `journey.action` e `journey.result`.
- **`workflow.current_stage`** (opcional): a fase atual, em `stage.name`, `stage.id`, `stage.group`, `stage.status` e `stage.started_at` (ISO-8601 com fuso).
- **`workflow.stage_map`** (opcional): o mapa de fases, no campo `stage_map`, como JSON:

  ```json
  {
    "status": { "code": "EM_ANALISE", "label": "Em análise" },
    "groups": [
      {
        "id": 1, "name": "Cadastro", "date": "2026-01-10T09:00:00-03:00", "color": "GREEN",
        "stages": [
          { "name": "Validação de documentos", "status": "CLOSED", "position": "DONE",
            "startedAt": "2026-01-10T09:00:00-03:00", "endedAt": "2026-01-10T09:20:00-03:00", "mandatory": true }
        ]
      }
    ]
  }
  ```

  `color` é `GREEN`, `YELLOW` ou `RED` (semáforo do prazo do grupo).

Sem os eventos `workflow.*`, a tela usa a última etapa da jornada como fase atual e monta as macrofases pela ordem dos eventos.

## Segurança

- **Credenciais:** ficam só no `backend/.env`, que está no `.gitignore`.
- **Dados pessoais:** o cockpit não tem login próprio. CPF, CNPJ e e-mails são mascarados nas notas exibidas. Rode atrás de uma autenticação, como um proxy ou SSO, se for expor fora da sua máquina.
- **TLS:** `TLS_INSECURE=1` desliga a validação. Use só com certificados internos auto-assinados.

## Licença

[MIT](LICENSE)

## Live Engineering Lab

[Public simulation](https://allan-oshima-portfolio.web.app/lab/) · [Private lab and offline build](lab/README.md)
