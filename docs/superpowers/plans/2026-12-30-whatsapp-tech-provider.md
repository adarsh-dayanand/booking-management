# WhatsApp Tech Provider Readiness Implementation Plan

> Executed natively in one session (superpowers:executing-plans), test-first.

**Goal:** Clinics connect their existing WhatsApp Business app number; the platform follows Meta's current signup and webhooks.

**Spec:** `docs/superpowers/specs/2026-12-30-whatsapp-tech-provider-design.md`

## Global Constraints
- FB.login extras exactly `{ version: "v5" }`; handoff window 12 hours; idempotent SQL appended to `db/schema.sql`.
- Synced history and contacts are never stored or logged. Platform-owned numbers behave as before.
- No `Co-Authored-By` in commits. Files stay under 500 lines.

## Review Focus
- A history webhook (carries old patient messages) must never be answered or stored.
- A patient writing while staff are handling them gets no bot reply, and is still recorded.
- Connecting again (another number) must not inherit a previous "removed" state or sync marks.
- `account_update` for an unknown account is ignored without error.
- Meta failing the coexistence check must not lead to registering a Business app number.

## Tasks
### 1. Connect a coexistence number (server)
Files: `db/schema.sql`, `src/channels/metaGraph.ts`, `src/http/routes/consultantWhatsapp.ts`, `src/__tests__/whatsapp-connect.integration.test.ts`.
Produces: columns `whatsapp_coexistence boolean`, `whatsapp_contacts_synced_at`, `whatsapp_history_synced_at`,
`whatsapp_status text` (null|removed|offline|banned), `whatsapp_payment_issue_at`; connection view fields
`coexistence: boolean`, `status`, `paymentIssue: boolean`; `meta.onboardingInfo(token, phoneId)`, `meta.requestSync(token, phoneId, type)`.
- [ ] Tests: no `/register`; both `smb_app_data` requests; repair retries only the failed one; lookup failure → 400, nothing stored; reconnect resets state. Fail, implement, pass, commit.

### 2. Webhooks: handoff and account state
Files: `db/schema.sql` (`wa_handoffs`), new `src/channels/whatsappEvents.ts`, `src/http/routes/whatsappWebhook.ts`,
`src/channels/whatsapp.ts`, new `src/__tests__/whatsapp-webhook.integration.test.ts`.
Produces: `recordEchoes(value)`, `isHandedOff(tenantId, phone): Promise<boolean>`, `applyAccountUpdate(entryId, value)`, `flagPaymentIssue(phoneNumberId)`.
- [ ] Tests: the Review Focus cases; silenced then resumes after 12h; removed/banned stop sends; reconnect restores; 131042 flags payment. Fail, implement, pass, commit.

### 3. Signup popup and screens
Files: `web/src/consultant/facebook.ts`, `pages/WhatsApp.tsx`, `consultant/types.ts`, `admin/types.ts`, `admin/pages/Consultants.tsx`,
`src/http/routes/admin.ts`, `src/http/openapi.ts`, web tests.
- [ ] Tests: extras is v5; both success events resolve; `messaging_account_ids` used; new copy and state alerts; admin badge. Fail, implement, pass, commit.

### 4. Policy pages and docs
Files: `website/privacy.html`, `website/terms.html`, new `docs/whatsapp-tech-provider.md`, `README.md`.
- [ ] Placeholders, privacy sentences, checklist, README. Run all tests and both builds, commit.
