# FlowBlocks — Firebase SaaS Foundation (Public Beta)

**[Try the live app](https://flowblockss.web.app)**

FlowBlocks is a Visual Systems IDE for builders designing architectures and systems with AI. This repository houses the React/Vite SaaS app — including the native React editor (no iframe) — with Firebase Authentication, Cloud Firestore persistence, Cloud Functions, and Firebase Hosting. Agents and contributors: start with `AGENTS.md`.

## Where I stopped

**Last worked on:** 4 October 2026 · **State:** public beta

- **Done:** the native React editor replaced the old iframe version. Projects, billing plans, the AI gateway and hosting deploys all work.
- **Next, in order** (full list in [`AUTONOMOUS-LOOP.md`](AUTONOMOUS-LOOP.md)):
  1. Fix duplicate node ids after a Mermaid round trip. The failing test is parked in `tests/core/fuzz.test.mjs.wip`.
  2. Add a Content-Security-Policy header, tested against a real 3D load and a real checkout.
  3. Decide the real limit of the Max plan. "Unlimited" currently tops out at about 20,000 blocks.
- **Experiments:** five branches named `loop/*` hold unfinished trials of the 3D view, AI dock, canvas, memory and side panels.

---

## Architecture Overview

```text
React Router SPA (Vite)
├── /                    Landing Page (public/legacy/landingpage.html)
├── /login               Firebase Auth (Google, Email/Password, Password Reset)
├── /app                 Protected Dashboard (Personal Workspace Projects)
├── /app/:projectId      Protected Editor (native React editor, lazy chunk)
├── /billing             Plan & Entitlements Overview (Free, Pro, Max)
└── /settings            Account & Workspace Settings

Persistence Layer (Cloud Firestore + Local IndexedDB Fallback)
├── users/{uid}                           User Profile & Plan (live listener)
├── projectQuota/{uid}                    Project-cap counter (rules-enforced)
├── workspaces/{workspaceId}               Personal Workspace
│   └── members/{uid}                     Workspace Membership & Role
└── projects/{projectId}                  Serialized GraphIR, Revision & Metadata

Backend (Firebase Cloud Functions v2)
├── serviceHealth                         Callable health check
├── aiGateway                             Callable AI Proxy & Entitlement Guard
├── getUsage / recordUsage                Callable Usage Metering
├── createBillingOrder / verifyPayment    Callable Razorpay Billing
├── razorpayWebhook                       HTTP Webhook Handler
└── validateCoupon                        Callable Coupon Redemption
```

---

## Setup Instructions

### 1. Prerequisites
- **Node.js**: v20 or higher (`node -v`)
- **npm**: v10 or higher
- **Firebase CLI**: `npm install -g firebase-tools` (or run via `npx firebase`)
- **Java Runtime** (for Firebase Emulator Suite): JRE 17+ or OpenJDK

### 2. Environment Configuration
Copy `.env.example` to `.env`:
```sh
cp .env.example .env
```

Fill in your Firebase project configuration (or use the provided defaults for local emulators):
```env
VITE_FIREBASE_API_KEY=demo-api-key
VITE_FIREBASE_AUTH_DOMAIN=demo-flowblocks.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=demo-flowblocks
VITE_FIREBASE_APP_ID=demo-app-id
VITE_FIREBASE_FUNCTIONS_REGION=us-central1
VITE_USE_FIREBASE_EMULATORS=true
```

### 3. Running Locally with Firebase Emulator Suite

1. **Start the Firebase Emulators**:
   ```sh
   npm run emulators
   ```
   This boots:
   - **Auth Emulator**: `http://localhost:9099`
   - **Firestore Emulator**: `http://localhost:8080`
   - **Functions Emulator**: `http://localhost:5001`
   - **Hosting Emulator**: `http://localhost:5000`
   - **Emulator UI**: `http://localhost:4000`

2. **In a separate terminal, start the Vite Dev Server**:
   ```sh
   npm run dev
   ```
   Open the printed URL (typically `http://localhost:5173`).

---

## Verification & Testing

| Suite | Command | Needs |
|---|---|---|
| Graph engine parity vs the legacy editor + editor store | `npm run test:core` | Node |
| Client unit + plan-limit drift (client ↔ functions ↔ rules) | `npm run test:client` | Node |
| Cloud Functions (GitHub analyzer) | `npm run test:functions` | `npm ci --prefix functions` |
| Firestore security rules | `npm run test:rules:isolated` | Java (starts the emulator) |
| Services against the real rules (quota, conflicts, live profile) | `npm run test:integration` | Java (Auth + Firestore emulators) |
| Browser end-to-end (native editor, sheets) | `npm run test:e2e` | Local Chrome/Edge (`CHROME_PATH`) |
| Legacy single-file algorithm checks | `node test-clone.mjs && node test-layout.mjs && node test-scale.mjs` | Node |
| Production build | `npm run build` | Node |

CI (`.github/workflows/ci.yml`) runs all of the above.

---

## Deliverables Summary

| # | Deliverable | Location / Implementation |
|---|---|---|
| 1 | **Working Authentication** | [`src/features/auth/AuthContext.jsx`](src/features/auth/AuthContext.jsx), [`src/pages/LoginPage.jsx`](src/pages/LoginPage.jsx) (Google popup, email/password registration, login, logout, password reset, persistent auth). |
| 2 | **Working Project Dashboard** | [`src/pages/DashboardPage.jsx`](src/pages/DashboardPage.jsx) (create, rename, open, duplicate, delete with modal, timestamps, recent projects). |
| 3 | **Project Save / Load** | [`src/services/projectService.js`](src/services/projectService.js) (Cloud Firestore `projects/{projectId}` with optimistic concurrency). |
| 4 | **Autosave** | [`src/pages/EditorPage.jsx`](src/pages/EditorPage.jsx) (800ms debounce, status indicators: Editing / Saving… / Saved / Local sync pending / Conflict, IndexedDB fallback). |
| 5 | **User / Workspace Model** | [`src/services/workspaceService.js`](src/services/workspaceService.js) (`users/{uid}`, `workspaces/{workspaceId}`, `workspaces/{workspaceId}/members/{uid}`). |
| 6 | **Free / Pro / Max Entitlements** | [`src/features/entitlements.js`](src/features/entitlements.js) (`canUseAI`, `canCreateProject`, `canUseFeature`, `getEntitlement`). |
| 7 | **Firestore Security Rules** | [`firestore.rules`](firestore.rules) (validates membership, ownership, revision increments, and blocks client plan escalation). |
| 8 | **Firebase Hosting Configuration** | [`firebase.json`](firebase.json) (SPA rewrite `**` to `/index.html`, public `dist`). |
| 9 | **Emulator Configuration** | [`firebase.json`](firebase.json) (ports: 9099, 8080, 5001, 5000, 4000). |
| 10 | **Environment Variables Template** | [`.env.example`](.env.example). |
| 11 | **Setup Instructions** | Documented in this README. |
| 12 | **Manual QA Checklist** | Detailed below. |

---

## Manual QA Checklist

Follow this checklist to verify the public beta SaaS foundation:

### 1. Authentication & Session Persistence
- [ ] **Registration**: Navigate to `/login`, switch to "Create account", enter a valid email and 6+ character password. Click "Create account". Confirm redirection to `/app`.
- [ ] **Workspace Bootstrap**: In Firebase Emulator UI (`http://localhost:4000/firestore`), inspect:
  - `users/{uid}` has `plan: "free"`, `personalWorkspaceId: "personal_{uid}"`.
  - `workspaces/personal_{uid}` has `ownerUid: "{uid}"`, `kind: "personal"`.
  - `workspaces/personal_{uid}/members/{uid}` has `role: "owner"`.
- [ ] **Persistent Session**: Refresh `/app`. Confirm you remain signed in without redirect to `/login`.
- [ ] **Logout**: Click "Log out" in the dashboard header. Confirm immediate redirection to `/login`. Accessing `/app` redirects back to `/login`.
- [ ] **Login**: Sign back in with the registered email and password. Confirm dashboard opens.
- [ ] **Google Sign-In**: Click "Continue with Google". Complete popup sign-in. Confirm account and workspace provisioned.
- [ ] **Password Reset**: On `/login`, switch to "Forgot password?", enter email, click "Send reset email". Confirm success notice.

### 2. Project Dashboard Operations
- [ ] **Create Project**: Click "New project". Confirm new project row appears and opens `/app/:projectId`.
- [ ] **Rename Project**: In the dashboard, click "Rename" on a project row. Enter a new name and click "Save". Confirm the project name updates immediately.
- [ ] **Duplicate Project**: Click "Duplicate". Confirm a new project titled `<Name> copy` is created and appears in the list.
- [ ] **Delete Project with Modal**: Click "Delete". Confirm the confirmation modal appears. Click "Cancel" (dialog dismisses without delete). Click "Delete" again and confirm "Delete project". Confirm row is removed from dashboard and Firestore.
- [ ] **Recent Projects Sorting**: Create or edit two projects; verify the most recently edited project appears at the top.

### 3. Editor Loading & Autosave
- [ ] **Open Project**: Click on a project in `/app`. Confirm the legacy editor loads inside the frame with the graph intact.
- [ ] **Save Status Progression**:
  - Add a block or edit Mermaid syntax.
  - Notice status immediately updates to "Editing…" in the editor top bar.
  - After 800ms debounce, status updates to "Saving…".
  - Upon server commit, status confirms "Saved".
- [ ] **Page Refresh**: Refresh the browser while on `/app/:projectId`. Confirm the latest modifications reload accurately.

### 4. Offline Fallback & Conflict Handling
- [ ] **Offline Editing**:
  - In DevTools Network tab, switch throttling to "Offline".
  - Edit a node in the canvas.
  - Confirm status changes to "Saved locally • sync pending".
  - Data is saved to client IndexedDB cache (`flowblocks-saas`).
- [ ] **Online Recovery**:
  - Switch Network back to "Online".
  - Observe automatic flush: status transitions to "Saving…" then "Saved".
- [ ] **Conflict Prevention**:
  - If a newer revision exists in Firestore than the client's cached revision, confirm the system refuses to clobber server data blindly, showing a "Conflict" banner and preserving local edits in cache.

### 5. Plan Entitlements & AI Gating
- [ ] **Free Tier AI Gating**:
  - As a user with `plan: "free"`, open the editor.
  - Confirm the AI dock is hidden and AI quick actions trigger "AI is unavailable on the Free plan."
- [ ] **Pro / Max Tier AI**:
  - In Emulator UI Firestore, edit `users/{uid}` to set `plan: "pro"`.
  - Reload editor. Confirm AI dock appears and is active.
- [ ] **Billing & Settings Shell Routes**:
  - Navigate to `/settings`. Verify user email, workspace ID, and active plan are displayed.
  - Navigate to `/billing`. Verify plan entitlements (AI tier, 3D) are displayed.

### 6. Hosting & Route Deep-Linking
- [ ] **Direct Navigation**: Paste `/app` and `/settings` directly into a new browser tab. Verify correct page loads without 404.
- [ ] **Direct Editor Deep Link**: Paste `/app/<projectId>` directly into a new tab. Verify project loads without routing error.
- [ ] **404 Route**: Navigate to `/unknown-path-xyz`. Verify NotFoundPage appears with "Go home" link.
