import { createRoot } from 'react-dom/client';
import {
  Activity,
  ArrowUpRight,
  Check,
  ChevronRight,
  GitBranch,
  RotateCcw,
  Download,
  CircleAlert,
  Play,
  Network,
  Languages,
  Terminal,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { run, impact, cases, links, type Phase } from './engine';
import './style.css';
import records from './evidence.json';
import executions from './runs.json';
const checkpoints: Record<string, Phase[]> = {
  '1': ['ready', 'alert'],
  '2': ['ready', 'alert', 'rca'],
  '3': ['ready', 'alert', 'rca', 'review'],
  '4': ['ready', 'alert', 'rca', 'review'],
  '5': ['ready', 'alert', 'rca', 'review', 'running', 'healthy'],
  '6': ['ready', 'alert', 'rca', 'review', 'running', 'failed'],
};

const query = new URLSearchParams(location.search);
const en = query.get('lang') === 'en';
const t = (pt: string, eng: string) => (en ? eng : pt);
const lang = en ? 'en' : 'pt';
document.documentElement.lang = lang;
const labels: Record<Phase, string> = {
  ready: t('Injetar falha', 'Inject fault'),
  alert: t('Investigar causa', 'Investigate cause'),
  rca: t('Revisar correção', 'Review fix'),
  review: t('Simular execução AWX', 'Simulate AWX job'),
  running: t('Validando…', 'Verifying…'),
  failed: t('Tentar novamente', 'Retry job'),
  healthy: t('Novo incidente', 'New incident'),
};
const events: Record<Phase, string> = {
  ready: t('Serviços disponíveis', 'All services available'),
  alert: t('Alerta P1 aberto', 'P1 alert raised'),
  rca: t('Causa identificada', 'Root cause found'),
  review: t('Correção proposta', 'Fix proposed'),
  running: t('Job em execução', 'Job running'),
  failed: t('Validação falhou', 'Health check failed'),
  healthy: t('Recuperação validada', 'Recovery verified'),
};
const coords: Record<string, number[]> = {
  store: [67, 168],
  gateway: [217, 168],
  accounts: [216, 55],
  orders: [370, 168],
  payments: [527, 55],
  inventory: [527, 168],
  queue: [527, 281],
  postgres: [690, 55],
  redis: [690, 168],
  notifications: [690, 281],
};
const source = 'https://github.com/xSantiago3/';
function Lab() {
  const [index, select] = useState(
    Math.max(
      0,
      cases.findIndex((c) => c[0] === query.get('case')),
    ),
  );
  const [
    target,
    titlePT,
    titleEN,
    evidence,
    key,
    ,
    good,
    errors,
    latency,
    job,
  ] = cases[index];
  const [history, log] = useState<Phase[]>(() => {
    const path: Phase[] = ['ready'];
    for (const code of (query.get('trail') || '').slice(0, 200)) {
      const next = run(path[path.length - 1], code === 'f');
      if (next === 'ready') break;
      path.push(next);
    }
    return path.length > 1
      ? path
      : checkpoints[Number(query.get('step'))] || ['ready'];
  });
  const phase = history[history.length - 1];
  const active = phase !== 'ready' && phase !== 'healthy';
  const [fail, inject] = useState(query.get('fail') === '1');
  const [focus, pick] = useState<string | null>(null);
  const [before, compare] = useState(false);
  const [ask, question] = useState('');
  const [answer, reply] = useState('');
  const affected = impact(target);
  const highlighted = focus ? impact(focus) : active || before ? affected : [];
  const { ticket, diagnosis, diff } = records.find(
    (row) => row.ticket.ci === target,
  )!;
  const incident = ticket.number;
  const checkpoint =
    phase === 'healthy'
      ? 5
      : phase === 'failed'
        ? 6
        : Math.min(history.length - 1, 3);
  const resume =
    '&step=' +
    checkpoint +
    '&trail=' +
    history
      .slice(1)
      .map((s) => (s === 'failed' ? 'f' : 's'))
      .join('') +
    '&fail=' +
    (fail ? 1 : 0);
  const label = en ? titleEN : titlePT;
  const reset = (i: number) => {
    select(i);
    log(['ready']);
    pick(null);
    inject(false);
    compare(false);
    reply('');
    question('');
  };
  function step() {
    if (phase === 'healthy') {
      reset(index);
      return;
    }
    pick(null);
    compare(false);
    reply('');
    log((h) => [...h, run(phase, fail)]);
  }
  useEffect(() => {
    if (phase !== 'running') return;
    const timer = setTimeout(() => {
      log((h) => [...h, run('running', fail)]);
      inject(false);
    }, 2000);
    return () => clearTimeout(timer);
  }, [phase, fail]);
  const graph =
    '/graph/?theme=dark&lang=' +
    lang +
    '&case=' +
    target +
    '&fault=' +
    (active || before ? target : '') +
    resume;
  const status = events[phase];
  const statusClass = phase === 'failed' ? 'red' : active ? 'amber' : 'green';

  return (
    <>
      <header>
        <div>
          <a className="logo" href={'/' + lang + '/'}>
            道
          </a>
          <strong>Command Center</strong>
          <span className="tag">AIOps Lab</span>
          <nav>
            <a href={graph}>
              Knowledge Graph <ArrowUpRight />
            </a>
            <a
              href={'?lang=' + (en ? 'pt' : 'en') + '&case=' + target + resume}
            >
              <Languages />
              {en ? 'PT' : 'EN'}
            </a>
          </nav>
        </div>
      </header>
      <main>
        <section className="intro">
          <div>
            <small>ALLAN OSHIMA　/　LIVE ENGINEERING LAB</small>
            <h1>{t('Operações em tempo real', 'Live operations')}</h1>
            <p>
              {t(
                'Ambiente simulado • Explore o impacto de uma falha e recupere a loja.',
                'Simulation • Explore the impact of an outage and recover the store.',
              )}
            </p>
          </div>
          <button className="quiet" onClick={() => window.print()}>
            <Download />
            {t('Relatório PDF', 'PDF report')}
          </button>
        </section>
        <div className="controls">
          <label>
            {t('Cenário', 'Scenario')}{' '}
            <select
              disabled={phase === 'running'}
              value={index}
              onChange={(e) => reset(+e.target.value)}
            >
              {cases.map((c, i) => (
                <option key={c[0]} value={i}>
                  {en ? c[2] : c[1]}
                </option>
              ))}
            </select>
          </label>
          <button
            className="quiet"
            aria-label={t('Reiniciar', 'Reset')}
            onClick={() => reset(index)}
          >
            <RotateCcw />
          </button>
          <button
            className="primary"
            disabled={phase === 'running'}
            onClick={step}
          >
            <Play />
            {labels[phase]}
          </button>
        </div>
        <section className="kpis">
          {[
            [
              t('Disponibilidade', 'Availability'),
              (active ? 100 - errors : 100) + '%',
            ],
            [t('Erros', 'Error rate'), (active ? errors : 0) + '%'],
            [
              t('Latência P95', 'P95 latency'),
              (active ? latency : 120) + ' ms',
            ],
            [
              t('Impacto', 'Affected'),
              (active ? affected.length : 0) + ' / 10',
            ],
          ].map(([key, value], i) => (
            <article key={key}>
              <small>{key}</small>
              <b className={active ? 'red' : 'green'}>{value}</b>
              <svg className="spark" viewBox="0 0 100 30" aria-hidden>
                <polyline
                  points={
                    '0,23 12,23 19,21 24,24 31,22 40,23 45,22 ' +
                    (phase === 'ready'
                      ? '65,23 75,21 100,23'
                      : '48,5 54,8 65,3 74,7 ' +
                        (active ? '85,4 100,6' : '80,22 100,22'))
                  }
                  transform={i === 0 ? 'translate(0,30) scale(1,-1)' : ''}
                  stroke={active ? '#fd887b' : '#54dabc'}
                  fill="none"
                  strokeWidth="2"
                />
              </svg>
            </article>
          ))}
        </section>
        <div className="grid">
          <div>
            <article className="graph">
              <h2>
                <Network />
                Knowledge Graph <a href={graph}>{t('Explorar', 'Explore')} ↗</a>
              </h2>
              <div className="legend">
                <span className="green">● {t('Normal', 'Healthy')}</span>
                <span className="amber">● {t('Impacto', 'Impact')}</span>
                <span className="red">● {t('Origem', 'Origin')}</span>
              </div>
              <div className="canvas">
                <svg
                  viewBox="0 0 760 335"
                  role="group"
                  aria-label="Service map"
                >
                  <defs>
                    <marker
                      id="a"
                      viewBox="0 0 10 10"
                      refX="9"
                      refY="5"
                      markerWidth="5"
                      markerHeight="5"
                      orient="auto-start-reverse"
                    >
                      <path d="M0 0L10 5L0 10" fill="#819695" />
                    </marker>
                  </defs>
                  {Object.entries(links).flatMap(([a, deps]) =>
                    deps.map((b) => {
                      const [x, y] = coords[a],
                        [u, v] = coords[b];
                      const edge =
                        highlighted.includes(a) && highlighted.includes(b);
                      return (
                        <path
                          key={a + b}
                          className={edge ? 'edge' : ''}
                          d={
                            a === 'gateway' && b === 'accounts'
                              ? 'M217 145V80'
                              : 'M' +
                                (x + 60) +
                                ' ' +
                                y +
                                'H' +
                                (x + u) / 2 +
                                'V' +
                                v +
                                'H' +
                                (u - 63)
                          }
                          fill="none"
                          stroke={edge ? '#ffc976' : '#526066'}
                          strokeWidth="2"
                          markerEnd="url(#a)"
                        />
                      );
                    }),
                  )}
                  {Object.entries(coords).map(([id, [x, y]]) => (
                    <g
                      key={id}
                      role="button"
                      aria-label={id}
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          pick(id);
                        }
                      }}
                      onClick={() => pick(id)}
                      transform={'translate(' + x + ' ' + y + ')'}
                      className={
                        highlighted.includes(id)
                          ? id === (focus || target)
                            ? 'red'
                            : 'amber'
                          : 'green'
                      }
                    >
                      <rect x="-60" y="-22" width="120" height="44" rx="9" />
                      <circle cx="-48" r="4" fill="currentColor" />
                      <text x="5" y="5" textAnchor="middle">
                        {id}
                      </text>
                    </g>
                  ))}
                </svg>
              </div>
              <div className="explain">
                {focus ? (
                  <>
                    <strong>What if · {focus}</strong>
                    <p>{highlighted.join(' ← ')}</p>
                    <button onClick={() => pick(null)}>
                      {t('Voltar ao cenário', 'Back to incident')}
                    </button>
                  </>
                ) : phase === 'healthy' ? (
                  <button onClick={() => compare(!before)}>
                    {before
                      ? t('Ver recuperação', 'Show recovery')
                      : t('Ver impacto anterior', 'Show previous impact')}
                  </button>
                ) : (
                  t(
                    'Selecione um serviço para prever o impacto de uma falha.',
                    'Select a service to predict the impact of an outage.',
                  )
                )}
              </div>
            </article>
            <article>
              <h2>
                <GitBranch />
                RCA & Self-Healing{' '}
                <a href={source + 'aiops-rca-agent'}>GitHub ↗</a>
              </h2>
              {history.includes('rca') ? (
                <>
                  <p>{diagnosis.hypothesis}</p>
                  <p>
                    {t(
                      'A configuração mudou antes do alerta. Restaurar',
                      'Configuration changed before the alert. Restore',
                    )}{' '}
                    <code>
                      {key}={good}
                    </code>
                    .
                  </p>
                  {history.includes('review') && (
                    <>
                      <pre>{diff}</pre>
                      <p>
                        {t(
                          'Diff verificado pelo Self-Healing em configuração fictícia.',
                          'Diff checked by Self-Healing against a synthetic configuration.',
                        )}
                      </p>
                      <a href={source + 'aiops-self-healing'}>
                        {t(
                          'Proposta de correção • ver projeto',
                          'Proposed fix • view project',
                        )}{' '}
                        ↗
                      </a>
                    </>
                  )}
                </>
              ) : (
                <p>
                  {t(
                    'Injete uma falha e investigue o alerta para ver o diagnóstico simulado.',
                    'Inject a fault and investigate the alert for a simulated diagnosis.',
                  )}
                </p>
              )}
            </article>
          </div>
          <div>
            <article aria-live="polite">
              <h2>
                <Activity />
                {t('Linha do tempo', 'Timeline')}{' '}
                <span className={statusClass}>
                  {phase === 'ready' ? 'SLO 99.9%' : incident}
                </span>
              </h2>
              <h3 className={statusClass}>{status}</h3>
              {phase !== 'ready' && (
                <p>
                  {label} · P1
                  <br />
                  {diagnosis.hypothesis}
                </p>
              )}
              {history.map((s, i) => (
                <div className="event" key={i}>
                  {s === 'failed' ? <CircleAlert /> : <Check />}
                  {events[s]}
                  {s === 'running' && ' · ' + job}
                </div>
              ))}
              {phase === 'review' && (
                <label className="failure">
                  <input
                    type="checkbox"
                    checked={fail}
                    onChange={(e) => inject(e.target.checked)}
                  />
                  {t(
                    'Simular falha de validação',
                    'Simulate failed verification',
                  )}
                </label>
              )}
              {phase === 'running' && <progress />}
              {phase !== 'ready' && (
                <button disabled={phase === 'running'} onClick={step}>
                  {labels[phase]}
                  <ChevronRight />
                </button>
              )}
            </article>
            <article>
              <h2>
                <Terminal />
                AWX · {t('Simulação', 'Simulation')}
              </h2>
              <pre>
                $ {job}.yml
                {history.includes('running')
                  ? '\nTASK [health_check] ' +
                    (phase === 'running'
                      ? '…'
                      : phase === 'failed'
                        ? 'FAILED'
                        : 'OK')
                  : '\n' + t('Aguardando aprovação', 'Awaiting approval')}
              </pre>
              <details>
                <summary>
                  {t(
                    'Execuções reais gravadas no laboratório',
                    'Recorded lab runs',
                  )}{' '}
                  ↗
                </summary>
                <p>
                  {t(
                    'Cada playbook restaura um serviço HTTP de teste e verifica a loja inteira.',
                    'Each playbook restores an HTTP test service and verifies the entire store.',
                  )}
                </p>
                {executions
                  .filter((item) => item.name === job)
                  .map((item) => (
                    <div key={item.id} className="event">
                      #{item.id} · {item.name} · {item.status} ·{' '}
                      {item.elapsed.toFixed(2)}s
                    </div>
                  ))}
                {job === 'restore_pool' && (
                  <p>
                    {t(
                      'O job 2 detectou que o Redis ainda estava indisponível. O job 3 restaurou o Redis.',
                      'Job 2 detected that Redis was still unavailable. Job 3 restored Redis.',
                    )}
                  </p>
                )}
              </details>
              <small>
                {t('WhatsApp • prévia local', 'WhatsApp • local preview')}
              </small>
              <p className="bubble">
                {phase === 'ready'
                  ? t('Nenhuma mensagem enviada.', 'No message sent.')
                  : incident + ' · ' + label + ' · ' + status}
              </p>
            </article>
            <article>
              <h2>{t('Consultar grafo', 'Query graph')}</h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const id = Object.keys(links).find((k) =>
                    ask.toLowerCase().includes(k),
                  );
                  if (!id) {
                    reply(
                      t(
                        'Informe o nome de um serviço do grafo.',
                        'Enter a service name from the graph.',
                      ),
                    );
                    return;
                  }
                  pick(id);
                  reply(
                    id +
                      ' · ' +
                      t('Impacto', 'Impact') +
                      ' → ' +
                      impact(id).join(', '),
                  );
                }}
              >
                <input
                  aria-label="Query"
                  required
                  value={ask}
                  onChange={(e) => question(e.target.value)}
                  placeholder={t('E se o Redis cair?', 'What if Redis fails?')}
                />
                <button aria-label="OK">
                  <ChevronRight />
                </button>
              </form>
              <p>
                {answer ||
                  t(
                    'Consulta local por nome do serviço.',
                    'Local lookup by service name.',
                  )}
              </p>
            </article>
          </div>
        </div>
        <footer>
          <a href={source + 'automation-cockpit'}>Command Center ↗</a>
          <a href={source + 'aiops-knowledge-graph'}>Knowledge Graph ↗</a>
          <a href={'/' + lang + '/'}>← {t('Portfólio', 'Portfolio')}</a>
        </footer>
      </main>
    </>
  );
}
createRoot(document.getElementById('root')!).render(<Lab />);
