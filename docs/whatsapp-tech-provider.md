# Registering Neem as a WhatsApp Tech Provider

Steps only the business owner can do, in order. Meta changes these screens and rules often; where this differs from
[Meta's Tech Provider guide](https://developers.facebook.com/docs/whatsapp/solution-providers/get-started-for-tech-providers),
follow Meta. Written 30 December 2026.

## 1. Before you apply
- [ ] Host the server at a public **HTTPS** address and set `BASE_URL` to it (not `localhost`).
- [ ] In `website/privacy.html` and `website/terms.html`, replace `[contact email]`. The pages name the operator "Neem" in
      Bengaluru; if your registered legal name or address differs, use that, since Meta checks them.
- [ ] Publish the website, so `https://neem.arcwork.in/privacy` and `/terms` open.
- [ ] Run `npm run db:setup` against the production database.

## 2. Meta business and app
- [ ] In Meta Business Suite, create the business portfolio and complete **business verification** (legal name, address,
      registration documents).
- [ ] At [developers.facebook.com](https://developers.facebook.com/), create a **Business** app named Neem (the name can be
      changed later). Add an icon and the privacy and terms URLs.
- [ ] Add the **WhatsApp** product and **Facebook Login for Business**, and start the Tech Provider onboarding shown there.
- [ ] Facebook Login for Business → Configurations → create one from the **WhatsApp Embedded Signup** template with
      `whatsapp_business_management` and `whatsapp_business_messaging`. Copy the Configuration ID.
- [ ] Facebook Login settings: enable *Login with the JavaScript SDK* and add your domain to the allowed domains.
- [ ] Set in `.env`: `META_APP_ID`, `WHATSAPP_APP_SECRET` (App settings → Basic),
      `META_EMBEDDED_SIGNUP_CONFIG_ID`, `WHATSAPP_VERIFY_TOKEN` (any long random string).

## 3. Webhook
WhatsApp → Configuration: callback `https://<your-domain>/v1/webhooks/whatsapp`, your verify token, and subscribe to:

| Field | Why |
|---|---|
| `messages` | patient messages and delivery results |
| `account_update` | a clinic removing you, going offline or being banned |
| `smb_message_echoes` | staff replies from the Business app |
| `history`, `smb_app_state_sync` | required for Business app numbers; the server discards them |

## 4. App Review
Ask for **advanced access** to both WhatsApp permissions. Meta wants two screen recordings. While the app is in
development mode, someone with a role on the app can connect a **spare** number to record them:
- [ ] **Sending:** connect a number in the consultant dashboard, message it from a phone, show the reply arriving.
- [ ] **Template:** show the app creating `booking_update` (it happens on first connect) and then the template in
      WhatsApp Manager.

A separate "access verification" step is no longer required (Meta changelog, October 2025).
After approval, switch the app to **Live**.

## 5. What to tell each clinic
- Update the WhatsApp Business app first (2.24.17 or newer). The clinic's own number keeps working there.
- In the Neem dashboard: **WhatsApp → Connect WhatsApp number**, then finish within 24 hours if a sync warning appears.
- Add a **payment method** in WhatsApp Manager.
- Linked devices are signed out on connecting; link them again. WhatsApp for Windows isn't supported.
- Keep using the phone: after about two weeks of inactivity Meta can disconnect the number.
- When you reply to a patient yourself, the assistant stays quiet for that patient for 12 hours.

## Still unproven
Nothing here has run against live Meta. Connect one spare number end to end, including a staff reply from the app,
before onboarding a real clinic.
