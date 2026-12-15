# Command Center

The public build uses only the synthetic lab data and a read-only export of seven AWX jobs. No server credentials or live routes are included. Build with Node 22.21 or later using `npm ci`, `node --experimental-strip-types --test lab/scenarios.test.mjs` and `npm run lab -w frontend`. Serve frontend/dist/lab at /lab/ and the Knowledge Graph web lab build at /graph/.

## Private lab

The private scripts target the dedicated Debian KVM sandbox beside this checkout. They require the local .vm/start and .vm/shell helpers and never run inside the public website. Run `npm run build` first, then `lab/private.sh` from this repository. Access the local dashboard with admin and the random password from ../.vm/access. After 30 minutes with no authenticated page loads or POST actions, the server exits and shuts down the VM. The private UI displays real AWX history and launch controls. ServiceNow, Dynatrace and LLM credentials are deliberately absent.

The lab uses K3s, AWX Operator 2.19.1, AWX 24.6.1, and a Neo4j 5.26 instance. The Kubernetes manifests require an existing graph-auth secret with key auth and a unique neo4j/password value. The playbooks perform real HTTP restoration and validation against disposable test doubles. They never change production services. Run configure.py inside the guest after the AWX operator finishes and the task instance is ready. Only the laboperator execute role is granted on each template. Store and seed scripts run from the host. Keep ../aiops-knowledge-graph, ../aiops-rca-agent and ../aiops-self-healing checked out beside this repository for snapshot generation. The evidence script uses Pydantic 2 and the original agents' diagnosis evaluation and change application functions with synthetic inputs, without LLM calls.

From the parent workspace, run `python3 automation-cockpit/lab/verify.py test negative all` only on a disposable lab with delivery off. It injects real HTTP 503s into the sandbox. The seven recorded results include an intentionally unsuccessful recovery while Redis was unavailable. The public timing data is a snapshot, not a promise of performance.

WhatsApp forwarding is disabled by default. The local adapter runs only with an explicitly configured sender and recipient. Only the corporate instance may send. A SQLite reservation prevents duplicate attempts, including on restart. When delivery is uncertain, inspect the provider manually and do not replay. No recipient, message or job can be supplied by a public visitor.
