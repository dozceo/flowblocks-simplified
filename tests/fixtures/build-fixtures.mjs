/* Regenerates tests/fixtures/graphir/*.json using the LEGACY engine, which is the behavioral source
 * of truth. Run: node tests/fixtures/build-fixtures.mjs
 * Real exported projects (GraphIR JSON or full project records) can be dropped into
 * tests/fixtures/graphir/ by hand; the parity suite picks up every *.json file there. */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadLegacyFB, deterministic } from '../core/legacyCore.mjs';

const OUT = fileURLToPath(new URL('./graphir/', import.meta.url));
const { FB, realm } = loadLegacyFB();
fs.mkdirSync(OUT, { recursive: true });

const fromMermaid = (text) => {
  const r = FB.parseMermaid(text);
  if (!r.graph) throw new Error(r.errors[0].msg);
  const g = r.graph;
  const pos = FB.runLayout('layered', g.nodes.map((n) => ({ id: n.id, w: 150, h: 44 })), g.edges, g.board.direction, {});
  for (const n of g.nodes) { const p = pos.get(n.id); if (p) { n.x = Math.round(p.x); n.y = Math.round(p.y); } }
  return g;
};
const byLabel = (g, label) => g.nodes.find((n) => n.label === label);
const write = (name, value) => fs.writeFileSync(OUT + name, JSON.stringify(value, null, 2) + '\n');

deterministic(realm, () => {
  // 1. Simple graph with rich node fields.
  const simple = fromMermaid(FB.TEMPLATES[0].mermaid);
  Object.assign(byLabel(simple, 'API gateway'), { type: 'Service', status: 'in-progress', owner: 'platform', tags: ['edge', 'public'], description: 'Routes and authenticates every request.' });
  Object.assign(byLabel(simple, 'PostgreSQL'), { type: 'Database', status: 'done', w: 180, h: 64, scale: 1.2, align: 'left' });
  write('simple.json', simple);

  // 2. Nested modules (module inside module, one locked, one expanded).
  const nested = fromMermaid(`flowchart LR
    Client([Client]) --> Router[Request router]
    Router --> Auth[Auth]
    Router --> Quota[Quota check]
    Quota --> Provider[Model provider]
    Provider --> Cache[(Response cache)]
    Auth --> Audit[Audit log]`);
  const gateway = FB.mut.createModule(nested, ['Router', 'Auth', 'Quota', 'Provider', 'Cache'].map((l) => byLabel(nested, l === 'Router' ? 'Request router' : l === 'Quota' ? 'Quota check' : l === 'Provider' ? 'Model provider' : l === 'Cache' ? 'Response cache' : l).id), 'AI Gateway');
  const inner = FB.mut.createModule(nested, [byLabel(nested, 'Model provider').id, byLabel(nested, 'Response cache').id], 'Provider pool');
  inner.locked = true;
  gateway.collapsed = false;
  write('nested-modules.json', nested);

  // 3. Groups, nested subgraphs and a group colour.
  const groups = fromMermaid(`flowchart TB
    subgraph Frontend[Frontend]
      Web[Web app]
      Mobile[Mobile app]
      subgraph Shared[Shared UI]
        Kit[Component kit]
      end
    end
    subgraph Backend[Backend]
      API[API]
      Jobs[Background jobs]
    end
    Web --> API
    Mobile --> API
    API --> Jobs
    Kit -.-> Web`);
  groups.groups[0].color = 'teal';
  groups.groups[0].shadow = true;
  write('groups.json', groups);

  // 4. Notes of every kind and target type.
  const notes = fromMermaid(FB.TEMPLATES[2].mermaid);
  const mod = FB.mut.createModule(notes, [byLabel(notes, 'Transform').id, byLabel(notes, 'Feature store').id], 'Feature pipeline');
  const edge = notes.edges[0];
  notes.notes.push(
    { id: 'note_1', kind: 'note', title: 'Ingest is idempotent', body: 'Replays are safe.', targetType: 'node', targetId: byLabel(notes, 'Ingest').id, createdVersion: '', createdAt: 1 },
    { id: 'note_2', kind: 'decision', title: 'Use a DLQ', body: 'Bad events must never block the stream.', targetType: 'edge', targetId: edge.id, createdVersion: 'V1.0', createdAt: 2 },
    { id: 'note_3', kind: 'assumption', title: 'Schema changes are rare', body: '', targetType: 'module', targetId: mod.nodeId, createdVersion: '', createdAt: 3 },
    { id: 'note_4', kind: 'risk', title: 'Model drift', body: 'Scores degrade silently.', targetType: 'project', targetId: null, createdVersion: '', createdAt: 4 }
  );
  write('notes.json', notes);

  // 5. Custom edge styles.
  const edges = fromMermaid(`%%{ init: { 'flowchart': { 'curve': 'linear' } } }%%
flowchart LR
    A[Producer] ==> B[Broker]
    B -.->|async| C[Consumer]
    C --o D[Sink]
    C --x E[Dropped]
    A <--> F[Peer]
    A ~~~ G[Spacer]
    D --- E`);
  Object.assign(edges.edges[0], { relationshipType: 'publishes', description: 'At-least-once.', arrowStyle: 'straight', colorOverride: 'orange' });
  write('custom-edges.json', edges);

  // 6. Unsupported Mermaid lines, classes and styles are preserved.
  const unsupported = fromMermaid(`flowchart LR
    A[Start]:::hot --> B{Choice}
    B -->|yes| C[Done]
    classDef hot fill:#f96,stroke:#333
    class C hot,cold
    style B fill:#bbf
    click A "https://example.com"
    linkStyle 0 stroke:#f00`);
  write('unsupported-mermaid.json', unsupported);

  // 7. Large graph (modules + groups) for scale-sensitive paths.
  write('large-modules.json', FB.generateStress('modules', 420, { varied: true, perModule: 30 }));
  write('large-random.json', FB.generateStress('random', 900, { varied: true }));

  // 8. A project record with named + automatic versions.
  const v1 = FB.clone(simple);
  const v2 = FB.clone(simple);
  v2.nodes = v2.nodes.filter((n) => n.label !== 'Notification worker');
  v2.edges = v2.edges.filter((e) => v2.nodes.some((n) => n.id === e.target));
  byLabel(v2, 'Order service').label = 'Orders API';
  v2.nodes.push(FB.makeNode('Payments', { x: 900, y: 200, type: 'Service' }));
  write('project-with-versions.record.json', {
    id: simple.project.id, name: simple.project.name, updatedAt: 5, headVersionId: 'v_2', viewports: { root: { x: 10, y: 20, k: 0.8 } }, memoryVersions: [],
    graph: v2,
    versions: [
      { id: 'v_1', parentVersionId: null, branch: 'main', timestamp: 1, name: 'V1.0', description: 'First cut', auto: false, snapshot: v1 },
      { id: 'v_auto', parentVersionId: 'v_1', branch: 'main', timestamp: 2, name: 'Before restoring V1.0', description: '', auto: true, snapshot: v1 },
      { id: 'v_2', parentVersionId: 'v_1', branch: 'main', timestamp: 3, name: 'V1.1', description: '', auto: false, snapshot: v2 }
    ]
  });

  // 9. AI operation set covering every op type, including ones that must fail.
  write('ai-operations.ops.json', { summary: 'Add payments and harden the gateway', operations: [
    { op: 'createNode', args: { label: 'Payments', type: 'Service', tempId: 't1', shape: 'hexagon' }, reason: 'Checkout needs it' },
    { op: 'createEdge', args: { source: 'Order service', target: 't1', label: 'charges', relationshipType: 'calls' } },
    { op: 'updateNode', args: { nodeId: 'API gateway', status: 'blocked', tags: ['edge', ' rate-limited '] } },
    { op: 'renameNode', args: { nodeId: 'Catalog service', label: 'Catalog API' } },
    { op: 'updateEdge', args: { source: 'Web app', target: 'API gateway', label: 'HTTPS' } },
    { op: 'createGroup', args: { nodeIds: ['Web app', 'Mobile app'], name: 'Clients' } },
    { op: 'createModule', args: { nodeIds: ['Auth service', 'Redis sessions'], name: 'Identity', tempId: 'm1' } },
    { op: 'moveNodeToModule', args: { nodeId: 't1', moduleId: 'Identity' } },
    { op: 'addDecision', args: { title: 'Stripe for payments', body: 'Fastest path to launch.', targetId: 't1' } },
    { op: 'addRisk', args: { title: 'Gateway is a SPOF', targetId: 'API gateway' } },
    { op: 'addAssumption', args: { title: 'Traffic under 1k rps' } },
    { op: 'addNote', args: { title: 'Revisit after launch', targetId: 'Identity' } },
    { op: 'deleteEdge', args: { source: 'Orders', target: 'Event bus' } },
    { op: 'deleteNode', args: { nodeId: 'Notification worker' } },
    { op: 'changeLayout', args: { direction: 'TD' } },
    { op: 'createEdge', args: { source: 'Nope', target: 'API gateway' } },
    { op: 'createEdge', args: { source: 'API gateway', target: 'API gateway' } },
    { op: 'teleport', args: {} },
    { op: 'changeLayout', args: { direction: 'sideways' } }
  ] });
});
console.log('fixtures written to', OUT);
