import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from '../../components/ui/Button.jsx';
import { useAuth } from '../../features/auth/AuthContext.jsx';
import { createProject } from '../../services/projectService.js';
import { useFocusTrap } from '../../components/ui/useFocusTrap.js';

const IMPORT_PROMPT = `Analyze this repository and output ONE FlowBlocks-compatible Mermaid flowchart. No commentary, no explanation — a single fenced \`\`\`mermaid block and nothing else.

SCOPE
- Read the real code: entry points, routes/controllers, services, background jobs, queues, data stores, external APIs/SDKs.
- Ignore config, tests, build tooling, generated code, node_modules/vendor.
- Monorepo: each package/app is a top-level subgraph.

SYNTAX (FlowBlocks parses \`flowchart\` / \`graph\` only — nothing else)
- First line: \`flowchart LR\` (or \`TB\` if the flow is naturally top-down).
- One \`subgraph id[Name] ... end\` per real boundary: a service, a domain, a layer, a package. Nest subgraphs inside subgraphs to mirror real structure — don't flatten a layered system into one flat row.
- One node per component that does something on its own (a service, a route group, a worker, a datastore, an external API, a scheduled job). Never one node per file or function.
- Cap the top level at 8–12 items. If the system is bigger, push detail one level deeper into a nested subgraph instead of widening the top level.
- Reserved words — never use as an id: end, graph, flowchart, subgraph, class, classDef, style, click, linkStyle, direction.

SHAPES — only these bracket forms parse correctly, don't invent others:
  service/generic     id[Label]
  entry point / UI     id([Label])
  data store (DB/cache/bucket)  id[(Label)]
  external / third-party API    id{{Label}}
  decision / branch     id{Label}
  background job / worker  id[[Label]]

EDGES
  A --> B        calls / depends on
  A -.-> B       async — event, webhook, queue, cron
  A ==> B        the primary / highest-traffic path
  A -->|writes| B   label anything that isn't an obvious call

RULES
- Don't use classDef/class/style to encode meaning — FlowBlocks reads those as color only, never as data. Put anything that matters (what a block is, its role) in the label or subgraph name.
- Don't emit sequence/class/ER/state diagrams — flowchart/graph only.
- Don't guess a connection you can't verify from imports, route wiring, or client instantiation. Mark an uncertain boundary with a \`?\` in the label instead of inventing a dependency.`;

function stripFence(text) {
  const trimmed = text.trim();
  const m = /^```(?:mermaid)?\s*\n([\s\S]*?)\n?```$/.exec(trimmed);
  return m ? m[1].trim() : trimmed;
}

function guessName(text) {
  const m = /subgraph\s+\S+\s*\[([^\]]+)\]/.exec(text);
  return m ? m[1].trim().slice(0, 160) : 'Imported system';
}

export default function PasteMermaidCard({ onClose, returnFocusRef }) {
  const modalRef = useRef(null);
  useFocusTrap(modalRef, true, { restoreFocus: false }); // close() returns focus to the trigger
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function copyPrompt() {
    try { await navigator.clipboard.writeText(IMPORT_PROMPT); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch (_) { /* clipboard access denied — the prompt is still visible to select and copy manually */ }
  }

  function close() {
    onClose?.();
    returnFocusRef?.current?.focus?.();
  }

  async function submit() {
    const body = stripFence(text);
    if (!/^(flowchart|graph)\b/i.test(body)) {
      setError('That doesn\'t look like a Mermaid flowchart. Paste the fenced ```mermaid block the prompt above produces, starting with "flowchart" or "graph".');
      return;
    }
    setBusy(true); setError('');
    try {
      const name = guessName(body);
      const project = await createProject(user.uid, profile.personalWorkspaceId, name);
      sessionStorage.setItem(`flowblocks.importMermaid.${project.id}`, body);
      navigate(`/app/${encodeURIComponent(project.id)}`);
      close();
    } catch (err) {
      setError(err.message || 'Could not create the project.');
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={close}>
      <div className="panel gh-modal" ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="paste-mermaid-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="paste-mermaid-title">Already have a codebase?</h2>
        <p>Copy this prompt into Claude, Cursor or Codex, pointed at your repo. It reads your real architecture and hands back a map, grouped and labeled — paste it below.</p>
        <div className="gh-prompt-block">
          <pre>{IMPORT_PROMPT}</pre>
          <Button type="button" size="sm" aria-live="polite" onClick={copyPrompt}>{copied ? 'Copied' : 'Copy prompt'}</Button>
        </div>
        <label className="gh-paste-label">
          Paste the Mermaid result
          <textarea className="field gh-paste-textarea" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="```mermaid&#10;flowchart LR&#10;..." />
        </label>
        {error && <p className="notice error" role="alert">{error}</p>}
        <div className="gh-step-actions">
          <Button type="button" onClick={close} disabled={busy}>Cancel</Button>
          <Button type="button" variant="primary" onClick={submit} loading={busy} disabled={!text.trim()}>Paste Mermaid</Button>
        </div>
      </div>
    </div>
  );
}
