# Workspace patterns

For dashboards, editors, IDEs, canvas/graph tools, admin and data apps. The goal is a workspace that disappears around the user's work.

## Primary hierarchy
A complex app should clearly expose, in this priority order:
1. **Global context:** project/workspace identity.
2. **Primary mode:** what kind of work is happening (edit, review, 3D, AI…).
3. **Current object:** what is selected.
4. **Contextual actions:** what can be done to it.
5. **Status:** saved / syncing / offline / error / loading.

Everything else is secondary and should be quieter or one level down.

## Toolbars
Audit every control and classify it:

| Class | Treatment |
|---|---|
| CORE | Always visible |
| CONTEXTUAL | Appears only when its selection/mode is active |
| ADVANCED | Moves into a menu, the command palette, or an overflow menu |
| DUPLICATE | Remove the redundant entry point (keep the most discoverable one plus the shortcut) |
| EXPERIMENTAL | Moves into a "Labs" section or behind a flag |
| REMOVE | Delete only once you've confirmed an alternate path exists |

**No toolbar soup.** Don't keep a permanent row of 20 actions. Group by intent instead. For example **Build** (select, add, connect, group, module) · **Structure** (text source, dependencies, classification, 3D, validation) · **AI** (ask, plan, build, review). Adapt the principle to the product's own vocabulary rather than copying these labels.

Before moving or removing a control: grep every reference, shortcut, handler, persisted state, and test. Record it in the audit's "Must preserve" section.

## Contextual actions
- Nothing selected: global tools.
- Block/node selected: block tools.
- Edge selected: relationship tools.
- Module/container opened: module tools and a breadcrumb.
- 3D active: 3D controls only.
- Feature unavailable (no AI entitlement, offline): **hide it or explain it gracefully**. Don't fill the UI with disabled actions.

## Panels
Every panel must justify its permanent screen space. If the user doesn't need it continuously, make it a drawer, popover, sheet, context panel, or menu.

Side panels should:
- resize, with a minimum width, while respecting a minimum canvas width
- collapse, and remember their state when that's useful
- be keyboard accessible (toggle shortcut, focus management)
- become drawers/sheets on small screens, never vanishing without a replacement

## Canvas / editor
The canvas is sacred space.
- Keep floating controls minimal and out of the content's way.
- Zoom and pan are predictable (cursor-anchored zoom, consistent trackpad/wheel semantics).
- Preserve the selection and viewport across mode switches and reloads where possible.
- Provide fit-to-content, and keyboard shortcuts for common actions.
- Drag handles are large enough to grab (≥ 24px hit area even if visually smaller).
- Ports/connection handles show on hover, selection, or connect mode. They aren't visible all the time if that adds noise.

## Workspace continuity
Restore, where appropriate: last project, last module, selection, active panel, zoom and viewport, view mode, filters. Users should never have to rebuild their workspace each session.

## Save / sync status
Replace persistent **Save / Save Local / Sync / Upload** buttons with **one restrained status** when autosave exists: `Saved locally` · `Synced` · `Saving…` · `Offline` · `Pending changes` · `Sync issue` · `Conflict` · `Failed`. Clicking it reveals the storage details and a retry option. Always distinguish editing, saving, saved, offline, pending, conflict, and failed. Users must never have to guess whether their work exists. Explicit "save version/snapshot" is a separate concept from persistence and may stay.

## Empty states
Never show an unexplained blank region. Say what this area is, why it's empty, and what to do next.
✗ "No data." ✓ "No blocks yet. Add your first block or paste Mermaid."

## Loading states
- < 300ms: usually no loader. Don't flash spinners.
- 300ms – 1s: a subtle inline indicator.
- \> 1s: a skeleton, progress bar, or message explaining what's happening.
- Long processes say which step they're on and whether they can be cancelled.

## Error states
Answer: what happened? Did I lose work? What can I do? Can I retry? No raw stack traces for normal users. Log the details and show a human sentence plus an action.

## Modals / dialogs
Fit small screens and never extend outside the viewport (`max-height: calc(100dvh - 2*gutter)`, internal scroll). Visible close button. Escape closes. Focus moves in on open, is trapped while open, and returns to the trigger on close. No unnecessary nested dialogs. Destructive confirmations name the object being destroyed.

## Forms
Real `<label>`s. Placeholder is never the only label. Clear focus, error (with message, tied via `aria-describedby`), disabled, and loading states. Reasonable hit targets. Help text only where it's useful. Validate on blur/submit, not on every keystroke.

## Microinteractions and feedback
Every action gives feedback (state change, toast, inline confirmation). Every disabled action has a reason where it isn't obvious. Every destructive action is guarded by confirm or, preferably, undo.

## AI product UX
- AI is contextual, not dominant. Select something, then Ask / Plan / Build / Review.
- Show clearly **what context the AI sees**, and what is sent externally.
- Changes are **previewable before applying**: existing = solid, added = ghost/translucent, changed = highlighted, removed = faded/dashed. Offer **Apply · Modify · Reject**.
- Never silently modify important user structures.

## Privacy UI
Clearly separate local project state, cloud sync, analytics, and AI transmission. Never imply local data is uploaded when it isn't. If AI will send selected project data externally, say so at the point of use.

## Settings information architecture
Group as needed: Account · Workspace · Appearance · Editor · AI · Integrations · Sync/Storage · Privacy · Labs · Billing. Don't dump every preference into one list. Settings actions (e.g. "Declutter now") that duplicate toolbar actions should live in one place.

## Copy
Workspaces use precise labels, short helper copy, and tooltips where needed. No essays in product UI. Prefer ordinary language and let the technical term appear as a secondary label ("See what depends on this" rather than "Dependency traversal").

## Mobile / touch for workspaces
Recompose, don't shrink. Sidebars become drawers, split views become tabs, toolbars become a bottom sheet. Hover-only interactions need touch alternatives (long-press, visible button). Context-menu actions need an accessible mobile path. Touch targets are ≥ 44px where practical. Never use `scale(.7)`, and never hide essential functionality.
