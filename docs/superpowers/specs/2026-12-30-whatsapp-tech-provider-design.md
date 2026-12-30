# WhatsApp Tech Provider readiness: design

## Intent
Neem (operator location: Bengaluru) becomes a Meta Tech Provider so many clinics can each connect their **existing
WhatsApp Business app number** and keep using it on their phone while the assistant answers patients.
"Neem" is the app name for now and may change.

## Goals
- Meta's current Embedded Signup (v5), including WhatsApp Business app onboarding ("coexistence").
- Staff replies from the phone silence the assistant for that patient.
- Clinic and operator can see when a connection is broken or needs payment.
- A registration checklist for the Meta console.

## Non-goals
- Registering with Meta (business verification, App Review): done by the operator.
- Importing the clinic's chat history or contacts.
- Billing clinics for messages: each clinic adds its own payment method in WhatsApp Manager.
- A dashboard inbox or a manual "resume assistant" control.

## Approaches
1. **Coexistence on the existing signup flow (chosen).** Extend what exists. Clinics keep their number; more webhook work.
2. New or spare numbers only. Much less work; patients must learn a new number. Rejected by the owner.
3. A solution partner (BSP) in between. No App Review, but per-message markup and clinics tied to a third party. Not
   what was asked.

## Design
### Signup
- `FB.login` extras become `{ version: "v5" }`. Success events: `FINISH` and `FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING`.
  The account id is `messaging_account_ids[0]`, falling back to `waba_id`.
- The server decides coexistence itself (`GET /{phone}?fields=is_on_biz_app,platform_type`), never from the browser.
  If Meta can't answer, the connect fails with a retry message: registering a Business app number by mistake is worse.
- Coexistence: skip `/register`; subscribe, create the template, then request `smb_app_state_sync` and `history`
  (Meta requires both within 24 hours; each can be requested once). "Re-run setup" retries whichever failed.
- The data those syncs deliver is acknowledged and discarded, never stored or logged.

### Webhook (routed by `change.field`)
- `messages`: as today.
- `smb_message_echoes`: a message staff sent from the app. The assistant stays quiet for that patient for 12 hours
  after the latest one (builder's call: a constant). Edits and deletions don't extend it. Reminders and booking
  notices are still sent. The staff command number is never silenced.
- `account_update`: `PARTNER_REMOVED` / `PARTNER_APP_UNINSTALLED` / `ACCOUNT_DELETED` → removed;
  `ACCOUNT_OFFBOARDED` → offline; `DISABLED_UPDATE` with `DISABLE` → banned; `ACCOUNT_RECONNECTED` and `REINSTATE`
  → healthy. While removed, offline or banned, nothing is sent with that connection.
- Error 131042 on a send or status → "payment needed", cleared by "Re-run setup".
- Other fields are ignored.

### Screens
- Clinic WhatsApp page: says the number keeps working in the Business app and staff replies pause the assistant;
  shows removed / offline / banned / payment-needed states; reminds them to add a payment method.
- Admin console: the same state as a badge.

### Policy pages and docs
- `[Legal entity name]` → Neem, `[City]` → Bengaluru. Contact email and registered address stay as placeholders until
  the owner supplies them. Meta may require the registered legal name to match; change it then.
- Privacy policy says staff replies sent from the app are received, and synced history/contacts are discarded.
- `docs/whatsapp-tech-provider.md`: the registration checklist. README updated.

## Constraints
- No migration framework: schema changes are idempotent statements appended to `db/schema.sql`.
- Manual platform-owned numbers keep working unchanged.
- Nothing here can be verified against live Meta until App Review passes; tests use a fake Graph API.
