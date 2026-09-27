# FlowBlocks subscriptions and upgrade plan

**Status:** Product specification. Billing and Cloud Functions entitlements are not yet implemented. AI must run through Cloud Functions with an administrator-managed secret. Users must never be asked for a personal API key.

## The offer

**Headline:** Understand the whole system. Move from idea to architecture with confidence.

**Supporting copy:** Map a system once, then explore it as an editable canvas, Mermaid source, and 3D model. Ask AI about the system, plan changes, and build from the same authoritative model.

| | Free | Pro | Max |
|---|---|---|---|
| **Price** | ₹0 | **₹99/month** | **₹999/month** |
| **Outcome** | Start mapping a system | Build and evolve real projects with AI | Work at full scale and present the system in 3D |
| **Projects** | 3 editable local projects | Unlimited local projects | Unlimited local projects |
| **Blocks and connections** | 100 blocks per project | **6,000 blocks and connections combined per project** | Unlimited |
| **AI Ask, Plan, Build** | 10 requests per month | **100 requests per month** | Unlimited requests, subject to fair use and provider availability |
| **Named versions** | 7 per project | Unlimited | Unlimited |
| **2D editing and analysis** | Canvas, Mermaid sync, layout, search, modules, notes, analysis | Everything in Free | Everything in Pro |
| **3D** | Depth view preview | Full controls and guided tour | Everything in Pro |
| **Export** | Mermaid, GraphIR JSON, SVG, PNG | Complete backup, portable modules, 3D PNG snapshot | Everything in Pro plus GLB 3D export |

The Pro size rule is `nodes.length + edges.length <= 6000` per project. Show this definition in detailed plan terms and at the limit. If 6,000 of each was intended, change this rule before implementation and use the revised wording everywhere.

AI requests go through an authenticated Cloud Function. It checks the plan and allowance, then calls the model using the server secret. A request counts only when accepted for processing; rejected or failed requests do not consume the allowance. Pro's 100 requests reset each monthly billing period. Max should publish fair-use terms and abuse protections without advertising a routine numeric cap.

## Seven-day trial for both plans

- The visitor chooses a **Pro trial** or **Max trial**. That plan's benefits unlock for seven consecutive 24-hour periods from a server-recorded start time. Pro's trial has the Pro limits; Max's trial has the Max offer.
- **₹0 is charged during days 1–7. The first ₹99 or ₹999 charge is due on day 8**, at the exact date and time displayed before trial confirmation. Monthly renewals follow from that first billing date.
- If payment authorization is collected at trial start, checkout must clearly state that charging begins on day 8. If authorization is not collected, automatic day-eight billing is impossible: ask the customer to subscribe then. Do not promise an automatic charge until the payment flow supports it.
- The customer can cancel before the day-eight charge and pay ₹0. Put a direct cancellation route in Billing and show it at trial confirmation.
- One trial per eligible account. Switching tiers does not restart seven days. Eligibility, timestamps, payment state, and usage stay server-side.
- A successful first charge activates the selected tier. Cancellation or payment failure moves the account to Free without deleting projects, history, or exports. Existing work stays readable and GraphIR JSON remains available.

## Subscription screen copy

Lead with outcomes. The first view needs three clean cards, clear prices, and one action per card. Keep infrastructure, token jargon, speculative features, and support promises out of the sales copy.

**Heading:** Choose how far you want to take your system.

**Free — Make the first map.** Create and refine a system, understand its structure, and keep a portable copy. **CTA:** Continue free.

**Pro — Turn the map into a working system.** Grow projects to 6,000 blocks and connections, use 100 AI requests each month, keep every milestone, and share polished views. **₹99/month after a seven-day Pro trial. CTA:** Try Pro for 7 days.

**Max — See and share the whole architecture.** Work without a system-size limit, use AI without a routine request cap, and export a complete 3D model for reviews and presentations. **₹999/month after a seven-day Max trial. CTA:** Try Max for 7 days.

**Billing line beside each trial CTA:** “₹0 today. Your first payment is on [exact day, date, time] unless you cancel before then. Renews monthly. Cancel from Billing.” Use server-confirmed dates and show any tax-inclusive final amount before confirmation.

Place “Compare all features” and “How trial and cancellation work” behind clear links. Do not use hidden close controls, preselected higher plans, countdown pressure, or surprise upsells.

## Workspace upgrade moments

Show a prompt only after an action reveals a relevant limit. Never interrupt typing, dragging, undo/redo, autosave, or a running AI request. A passive prompt appears at most once per session and remains dismissed for seven days. Explicitly clicking a locked action may show its prompt. Keep drafts and import data intact.

| User action | Gate | Outcome message | CTA |
|---|---|---|---|
| Create a fourth project | Free | “Make room for your next system.” | Try Pro for 7 days |
| Add or import beyond 100 blocks | Free | “Keep building this system without stopping here.” | Try Pro for 7 days |
| Add a 6,001st combined block or connection | Pro | “Keep the whole architecture in one place.” | Try Max, or Get Max if trial used |
| Send the 11th monthly AI request | Free | “Keep moving from questions to changes.” | Try Pro for 7 days |
| Send the 101st AI request in a billing period | Pro | “Continue working with AI on this system.” | Try Max, or Get Max if trial used |
| Save an eighth named version | Free | “Keep every milestone as your system evolves.” | Try Pro for 7 days |
| Open full 3D controls or guided tour | Free | “Explore the system from every angle.” | Try Pro for 7 days |
| Export a 3D snapshot or portable module | Free | “Share the full picture of your work.” | Try Pro for 7 days |
| Export a GLB model | Free or Pro | “Bring your architecture into a 3D review.” | Try Max, or Get Max if trial used |

Each prompt names the attempted action, relevant limit and current usage, exact trial or price, and a safe way back. Never gate basic GraphIR JSON export or reading existing work. Close returns keyboard focus to the attempted action.

## Integration plan

1. **Account and billing authority.** Cloud Functions maintain trial eligibility, selected tier, billing status, period boundaries, and counters. Checkout and payment webhooks update records idempotently. The app receives a signed entitlement snapshot.
2. **Managed AI gateway.** Replace direct browser-to-Gemini calls with an authenticated Cloud Function. Keep the model key in a server-side secret manager. Enforce allowances and rate limits there. Do not store prompts by default.
3. **One feature-policy service.** A UI service such as `Plan.can(feature, usage)` and `Plan.require(feature, context, resume)` governs prompts. Keep GraphIR and pure calculations free of billing logic. Server checks remain authoritative.
4. **Gate all action routes.** Cover project creation, mutations/imports, AI Ask/Plan/Build, versions, 3D controls, and exports through toolbar, menu, palette, and shortcuts. Check before mutation or network use; recheck in the action method.
5. **Subscription sheet and Billing.** Use the existing Sheets pattern and design tokens. Show current plan, usage, remaining trial time, exact first charge date and amount, renewal cadence, payment state, and cancellation action. Outcomes appear first; complete terms are one click away.
6. **Preserve local-first work.** Cache signed entitlements for a stated offline grace period. Existing projects and GraphIR JSON export remain accessible. Never erase or truncate data after downgrade or failed verification.
7. **Verify edge cases.** Test seven full 24-hour periods, day-eight charge, time zones, pre-charge cancellation, failed payment, webhook retries, trial switching, AI resets, concurrent requests, offline use, and over-limit work after downgrade.

## Launch checks

- Browser source, local storage, exports, and network responses never reveal the administrator API secret.
- Pro enforces 6,000 combined blocks/connections per project and 100 accepted AI requests per billing period.
- The exact first charge amount and date appear before confirmation and throughout the trial. Nothing is charged during days 1–7.
- Canceling before day eight prevents the first charge. Trial expiry preserves work and GraphIR JSON export.
- Prompts appear only at the relevant action, retain drafts, and do not repeatedly interrupt a session.
- The subscription screen leads with outcomes and clearly discloses limits and billing terms before confirmation.
