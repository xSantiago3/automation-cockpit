"""Seed the sandbox graph and verify its dependency paths via Neo4j."""
import json, pathlib, subprocess
base = pathlib.Path(__file__).resolve().parents[1]
links = json.loads((base/'frontend/src/lab/topology.json').read_text())
cypher = []
for service, deps in links.items():
    assert service.isalpha()
    cypher.append(f"MERGE (:LabService {{name:'{service}'}});")
    for dep in deps:
        assert dep in links and dep.isalpha()
        cypher.append(f"MERGE (a:LabService {{name:'{service}'}}) MERGE (b:LabService {{name:'{dep}'}}) MERGE (a)-[:DEPENDS_ON]->(b);")
cypher.append("MATCH (a:LabService)-[:DEPENDS_ON]->(b:LabService) RETURN a.name AS caller,b.name AS dependency;")
cmd = """sudo kubectl exec -i deploy/graph -- sh -c 'export NEO4J_PASSWORD="${NEO4J_AUTH#*/}" NEO4J_USERNAME=neo4j; cypher-shell --format plain'"""
proc = subprocess.run([base.parent/'.vm/shell',cmd],input='\n'.join(cypher)+'\n',text=True,capture_output=True)
if proc.returncode: raise SystemExit(proc.stderr)
rows = proc.stdout.split('caller, dependency\n')[-1].strip().splitlines()
edges = [json.loads('['+row+']') for row in rows]
assert sorted(edges)==sorted([k,v] for k,vs in links.items() for v in vs)
snapshot = {s:[b for a,b in edges if a==s] for s in links}
dest=base.parent/'aiops-knowledge-graph/web/src/api/snapshot.json'
dest.write_text(json.dumps(snapshot,indent=2)+'\n')
print('Neo4j verified',len(links),'nodes',len(edges),'edges')
