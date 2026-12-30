// Real database + the real webhook route, signed like Meta signs it. The assistant and Graph API are faked, so each test
// sees exactly whether a patient would have been answered. Covers staff taking over from the Business app and
// Meta telling us a clinic's account was removed, taken offline or banned.

import "dotenv/config";
import { createHmac, randomUUID } from "crypto";
import type { AddressInfo } from "net";
import type { Server } from "http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";

process.env.DATABASE_URL = process.env.DATABASE_URL_TEST ?? process.env.DATABASE_URL;
process.env.CRYPTO_KEY ||= Buffer.alloc(32, 9).toString("base64");
process.env.WHATSAPP_APP_SECRET = "app-secret-for-tests-0000000000";
process.env.WHATSAPP_ACCESS_TOKEN = "PLATFORM-TOKEN";
const bot = vi.hoisted(() => vi.fn(async () => ({ replyText: "bot reply" })));
vi.mock("../chat/conversation", () => ({ handleIncomingMessage: bot }));

let pool: Pool;
let server: Server;
let base: string;
let whatsapp: typeof import("../channels/whatsapp");
const tenantIds: string[] = [];
const realFetch = globalThis.fetch;
const sent: any[] = [];
let sendError: object | null = null;

const uniq = () => Math.floor(Math.random() * 9e9 + 1e9).toString();
const PATIENT = "919000011111";

async function clinic(over: { staff?: string } = {}) {
  const { encrypt } = await import("../lib/crypto");
  const c = { slug: `wh-${randomUUID().slice(0, 8)}`, phoneId: uniq(), wabaId: uniq(), id: "" };
  c.id = (await pool.query(
    `INSERT INTO tenants (name, slug, timezone, whatsapp_phone_number_id, whatsapp_waba_id, whatsapp_access_token_encrypted, whatsapp_coexistence, staff_whatsapp_number)
     VALUES ('WH Clinic', $1, 'Asia/Kolkata', $2, $3, $4, true, $5) RETURNING id`,
    [c.slug, c.phoneId, c.wabaId, encrypt("TENANT-TOKEN"), over.staff ?? null])).rows[0].id;
  tenantIds.push(c.id);
  return c;
}

/** Posts a signed webhook and waits for the processing that happens after Meta is acknowledged. */
async function webhook(field: string, value: object, entryId = "1") {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: entryId, changes: [{ field, value }] }] });
  const signature = "sha256=" + createHmac("sha256", process.env.WHATSAPP_APP_SECRET!).update(body).digest("hex");
  const res = await realFetch(`${base}/wa`, { method: "POST", headers: { "Content-Type": "application/json", "X-Hub-Signature-256": signature }, body });
  expect(res.status).toBe(200);
  await new Promise((r) => setTimeout(r, 150));
}
const meta = (phoneId: string) => ({ metadata: { phone_number_id: phoneId } });
const incoming = (phoneId: string, from = PATIENT) => webhook("messages", { ...meta(phoneId), messages: [{ id: `wamid.${randomUUID()}`, from, type: "text", text: { body: "hi" } }] });
const echo = (phoneId: string, over: object = {}) =>
  webhook("smb_message_echoes", { ...meta(phoneId), message_echoes: [{ id: `wamid.${randomUUID()}`, from: "15550783881", to: PATIENT, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "Dr here" }, ...over }] });
const row = async (id: string) => (await pool.query("SELECT * FROM tenants WHERE id = $1", [id])).rows[0];

beforeAll(async () => {
  const { default: express } = await import("express");
  const { whatsappWebhookRouter } = await import("../http/routes/whatsappWebhook");
  ({ pool } = await import("../lib/db"));
  whatsapp = await import("../channels/whatsapp");
  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { (req as any).rawBody = buf; } }));
  app.use("/wa", whatsappWebhookRouter);
  await new Promise<void>((resolve) => (server = app.listen(0, resolve)));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (!String(url).startsWith("https://graph.facebook.com/")) return realFetch(url, init);
    sent.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify(sendError ?? { messages: [{ id: "x" }] }), { status: sendError ? 400 : 200 });
  }));
});

beforeEach(() => {
  sent.length = 0;
  sendError = null;
  bot.mockClear();
  whatsapp.clearCredentialCache();
});

afterAll(async () => {
  vi.unstubAllGlobals();
  for (const table of ["patients", "conversations"]) await pool.query(`DELETE FROM ${table} WHERE tenant_id = ANY($1)`, [tenantIds]);
  await pool.query("DELETE FROM tenants WHERE id = ANY($1)", [tenantIds]);
  await new Promise((r) => server.close(r));
  await pool.end();
});

describe("staff replying from the WhatsApp Business app", () => {
  it("silences the assistant for that patient only, and still records them", async () => {
    const c = await clinic();
    await echo(c.phoneId);
    await incoming(c.phoneId);
    expect(bot).not.toHaveBeenCalled();
    expect(sent).toHaveLength(0);
    expect((await pool.query("SELECT 1 FROM patients WHERE tenant_id = $1", [c.id])).rowCount).toBe(1);
    await incoming(c.phoneId, "919000022222");
    expect(bot).toHaveBeenCalledTimes(1);
  });

  it("resumes 12 hours after the last staff message", async () => {
    const c = await clinic();
    await echo(c.phoneId, { timestamp: String(Math.floor(Date.now() / 1000) - 12 * 3600 - 60) });
    await incoming(c.phoneId);
    expect(bot).toHaveBeenCalledTimes(1);
  });

  it("ignores edits and deletions", async () => {
    const c = await clinic();
    await echo(c.phoneId, { type: "revoke" });
    await echo(c.phoneId, { type: "edit" });
    await incoming(c.phoneId);
    expect(bot).toHaveBeenCalledTimes(1);
  });

  it("never silences the staff command number", async () => {
    const c = await clinic({ staff: PATIENT });
    await echo(c.phoneId);
    await incoming(c.phoneId);
    expect(sent).toHaveLength(1);
  });

  it("never answers or stores synced history and contacts", async () => {
    const c = await clinic();
    const old = { ...meta(c.phoneId), messages: [{ id: "wamid.old", from: PATIENT, type: "text", text: { body: "old" } }] };
    await webhook("history", old);
    await webhook("smb_app_state_sync", old);
    expect(bot).not.toHaveBeenCalled();
    expect(sent).toHaveLength(0);
    expect((await pool.query("SELECT 1 FROM patients WHERE tenant_id = $1", [c.id])).rowCount).toBe(0);
  });
});

describe("account updates from Meta", () => {
  const update = (c: { wabaId: string }, event: string, more: object = {}) => webhook("account_update", { event, waba_info: { waba_id: c.wabaId }, ...more }, "partner-business");

  it.each(["PARTNER_REMOVED", "PARTNER_APP_UNINSTALLED", "ACCOUNT_DELETED"])("%s stops all sending for that clinic only", async (event) => {
    const c = await clinic();
    const other = await clinic();
    expect(await whatsapp.deliver(c.phoneId, PATIENT, "x")).toBe("sent");
    await update(c, event);
    expect((await row(c.id)).whatsapp_status).toBe("removed");
    expect(await whatsapp.deliver(c.phoneId, PATIENT, "x")).toBe("skipped"); // not even with the platform token
    expect((await row(other.id)).whatsapp_status).toBeNull();
  });

  it("offline and banned clear only with their own recovery event", async () => {
    const c = await clinic();
    // the offboarded event carries the account id on the entry, with no waba_info
    await webhook("account_update", { event: "ACCOUNT_OFFBOARDED" }, c.wabaId);
    expect((await row(c.id)).whatsapp_status).toBe("offline");
    await update(c, "ACCOUNT_RECONNECTED");
    expect((await row(c.id)).whatsapp_status).toBeNull();
    await update(c, "DISABLED_UPDATE", { ban_info: { waba_ban_state: "DISABLE" } });
    await update(c, "ACCOUNT_RECONNECTED");
    expect((await row(c.id)).whatsapp_status).toBe("banned");
    await update(c, "DISABLED_UPDATE", { ban_info: { waba_ban_state: "REINSTATE" } });
    expect((await row(c.id)).whatsapp_status).toBeNull();
  });

  it("ignores an account it doesn't know", async () => {
    const c = await clinic();
    await update({ wabaId: "000000" }, "PARTNER_REMOVED");
    expect((await row(c.id)).whatsapp_status).toBeNull();
  });
});

describe("payment problems (131042)", () => {
  it("are flagged from a delivery status", async () => {
    const c = await clinic();
    await webhook("messages", { ...meta(c.phoneId), statuses: [{ id: "wamid.1", status: "failed", recipient_id: PATIENT, errors: [{ code: 131042, title: "Business eligibility payment issue" }] }] });
    expect((await row(c.id)).whatsapp_payment_issue_at).toBeTruthy();
  });

  it("are flagged from a rejected send", async () => {
    const c = await clinic();
    sendError = { error: { code: 131042, message: "Business eligibility payment issue" } };
    expect(await whatsapp.deliver(c.phoneId, PATIENT, "x")).toBe("failed");
    expect((await row(c.id)).whatsapp_payment_issue_at).toBeTruthy();
  });
});
