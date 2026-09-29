/* FlowBlocks core — Synthetic stress-graph generator.
 * Ported verbatim from public/legacy/flowblocks.html (lines 1720–1800); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from './namespace.js';

FB.generateStress = (kind, count, extra) => {
  const g = FB.emptyGraph(`Stress ${kind} ${count}`);
  const n = Math.max(2, count | 0);
  const extras = extra || {};
  const node = (i, o) => {
    const labels = extras.longLabels ? (`Block ${i} — ${'throughput and failover '.repeat(3)}${i}`) : (`Block ${i}`);
    const shapes = ['rect', 'round', 'stadium', 'diamond', 'cylinder'];
    return FB.makeNode(labels, Object.assign({
      x: 0, y: 0, type: i % 7 === 0 ? 'Service' : i % 5 === 0 ? 'Database' : 'Job',
      status: i % 11 === 0 ? 'blocked' : i % 9 === 0 ? 'done' : '',
      shape: extras.varied ? shapes[i % shapes.length] : 'rect',
      scale: extras.varied && i % 17 === 0 ? 1.4 : 1,
      w: extras.varied && i % 13 === 0 ? 220 : undefined,
      h: extras.varied && i % 13 === 0 ? 72 : undefined
    }, o || {}));
  };
  if (kind === 'chain') {
    let prev = null;
    for (let i = 0; i < n; i++) {
      const nd = node(i, { x: i * 180, y: 0 });
      g.nodes.push(nd);
      if (prev) g.edges.push(FB.makeEdge(prev.id, nd.id));
      prev = nd;
    }
    if (n > 8) g.edges.push(FB.makeEdge(g.nodes[n - 1].id, g.nodes[Math.floor(n / 3)].id, { label: 'feedback' }));
  } else if (kind === 'branch') {
    const root = node(0, { x: 0, y: 0 }); g.nodes.push(root);
    for (let i = 1; i < n; i++) {
      const parent = g.nodes[Math.floor((i - 1) / 3)];
      const nd = node(i, { x: (i % 24) * 160, y: Math.floor(i / 24) * 90 });
      g.nodes.push(nd);
      g.edges.push(FB.makeEdge(parent.id, nd.id));
    }
    if (n > 20) g.edges.push(FB.makeEdge(g.nodes[n - 1].id, g.nodes[2].id, { label: 'feedback' }));
  } else if (kind === 'hub') {
    const hubs = Math.max(1, Math.min(12, extras.hubs || 4));
    for (let i = 0; i < n; i++) g.nodes.push(node(i, { x: (i % 40) * 140, y: Math.floor(i / 40) * 80 }));
    for (let i = hubs; i < n; i++) g.edges.push(FB.makeEdge(g.nodes[i % hubs].id, g.nodes[i].id));
  } else if (kind === 'cycles') {
    for (let i = 0; i < n; i++) g.nodes.push(node(i, { x: (i % 30) * 150, y: Math.floor(i / 30) * 90 }));
    for (let i = 0; i < n; i++) g.edges.push(FB.makeEdge(g.nodes[i].id, g.nodes[(i + 1) % n].id));
    for (let i = 0; i < n; i += 11) g.edges.push(FB.makeEdge(g.nodes[i].id, g.nodes[(i + 7) % n].id));
  } else if (kind === 'disconnected') {
    for (let i = 0; i < n; i++) g.nodes.push(node(i, { x: (i % 36) * 150, y: Math.floor(i / 36) * 80 }));
  } else if (kind === 'modules') {
    const per = extras.perModule || 25;
    const modCount = Math.max(1, Math.ceil(n / per));
    let made = 0;
    for (let m = 0; m < modCount && made < n; m++) {
      const take = Math.min(per, n - made);
      const ids = [];
      for (let i = 0; i < take; i++) {
        const nd = node(made + i, { x: (i % 6) * 160, y: Math.floor(i / 6) * 80 });
        g.nodes.push(nd); ids.push(nd.id);
      }
      if (ids.length > 1) {
        for (let i = 1; i < ids.length; i++) g.edges.push(FB.makeEdge(ids[Math.floor((i - 1) / 2)], ids[i]));
      }
      const mod = FB.mut.createModule(g, ids, `Module ${m + 1}`);
      if (mod) {
        const mn = g.nodes.find((x) => x.id === mod.nodeId);
        if (mn) { mn.x = (m % 8) * 260; mn.y = Math.floor(m / 8) * 160; }
      }
      made += take;
    }
  } else {
    const root = node(0, { x: 0, y: 0 }); g.nodes.push(root);
    for (let i = 1; i < n; i++) {
      const nd = node(i, { x: (i % 28) * 150, y: Math.floor(i / 28) * 88 });
      g.nodes.push(nd);
      if (i % 17 === 0) continue;
      g.edges.push(FB.makeEdge(g.nodes[Math.floor(Math.random() * i)].id, nd.id));
    }
    const grpSize = 8;
    for (let i = 0; i + grpSize < Math.min(n, 400); i += 40) {
      FB.mut.createGroup(g, g.nodes.slice(i, i + grpSize).map((x) => x.id), `Group ${Math.floor(i / 40) + 1}`);
    }
  }
  g.project.name = `Stress · ${kind} · ${g.nodes.length} blocks`;
  return g;
};
