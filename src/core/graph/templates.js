/* FlowBlocks core — Starter templates and the seed example.
 * Ported verbatim from public/legacy/flowblocks.html (lines 3790–3852); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from './namespace.js';

/* ---------- templates ---------- */
FB.TEMPLATES = [
  { id: 'software', name: 'Software architecture', blurb: 'Clients, gateway, services and data stores', mermaid: `flowchart LR
    Web([Web app]) --> Gateway[API gateway]
    Mobile([Mobile app]) --> Gateway
    Gateway -->|JWT| Auth[Auth service]
    Gateway --> Orders[Order service]
    Gateway --> Catalog[Catalog service]
    Auth --> Sessions[(Redis sessions)]
    Orders --> DB[(PostgreSQL)]
    Catalog --> DB
    Orders -.->|events| Bus{{Event bus}}
    Bus -.-> Notify[Notification worker]` },
  { id: 'journey', name: 'User journey', blurb: 'From first visit to retained user', mermaid: `flowchart LR
    Visit([Lands on site]) --> Signup[Signs up]
    Signup --> Onboard[Guided onboarding]
    Onboard --> First{First value in 5 min?}
    First -->|yes| Habit[Returns next day]
    First -->|no| Nudge[Email nudge]
    Nudge --> Onboard
    Habit --> Retained([Retained user])` },
  { id: 'pipeline', name: 'Data pipeline', blurb: 'Ingest, validate, transform, serve', mermaid: `flowchart LR
    Sources[[Event sources]] --> Ingest[Ingest]
    Ingest --> Validate{Schema valid?}
    Validate -->|no| DLQ[(Dead letter queue)]
    Validate -->|yes| Raw[(Raw store)]
    Raw --> Transform[Transform]
    Transform --> Features[(Feature store)]
    Features --> Model[Model scoring]
    Model --> Dash[Dashboard]` },
  { id: 'decision', name: 'Decision tree', blurb: 'Branching choices with outcomes', mermaid: `flowchart TB
    Start([New request]) --> Urgent{Urgent?}
    Urgent -->|yes| Impact{High impact?}
    Urgent -->|no| Backlog[Add to backlog]
    Impact -->|yes| Now[Do now]
    Impact -->|no| Delegate[Delegate]
    Backlog --> Review[Weekly review]` },
  { id: 'agent', name: 'AI agent workflow', blurb: 'Plan, act, observe with guardrails', mermaid: `flowchart LR
    Goal([User goal]) --> Plan[Planner]
    Plan --> Act[Tool call]
    Act --> Observe[Observe result]
    Observe --> Check{Goal met?}
    Check -->|no| Plan
    Check -->|yes| Answer([Final answer])
    Act -.-> Guard{{Guardrails}}
    Guard -.->|blocked| Plan
    Plan --- Memory[(Memory)]` },
  { id: 'business', name: 'Business process', blurb: 'Lead to renewal', mermaid: `flowchart LR
    Lead([Inbound lead]) --> Qualify{Qualified?}
    Qualify -->|no| Nurture[Nurture sequence]
    Qualify -->|yes| Demo[Demo]
    Demo --> Pilot[Pilot]
    Pilot --> Contract[Contract]
    Contract --> Onboard[Onboarding]
    Onboard --> Renewal([Renewal])
    Nurture -.-> Qualify` }
];

FB.EXAMPLE = `flowchart LR
    Teacher --> Dashboard
    Dashboard --> Students
    Students --> BrainMap
    BrainMap --> Intervention`;
