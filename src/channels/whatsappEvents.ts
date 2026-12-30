import { pool } from "../lib/db";
import { digitsOnly } from "../lib/phone";
import { clearCredentialCache } from "./whatsapp";

// What Meta tells us about a connected number besides patient messages.

/** How long the assistant stays quiet for a patient after staff last wrote to them from the Business app. */
const HANDOFF_MS = 12 * 60 * 60_000;

/** `smb_message_echoes`: messages the clinic sent from its WhatsApp Business app. */
export async function recordEchoes(value: any): Promise<void> {
  const phoneNumberId = value?.metadata?.phone_number_id;
  for (const echo of value?.message_echoes ?? []) {
    // edits and deletions are not staff taking over; a recipient without a phone number can't be matched
    if (echo?.type === "revoke" || echo?.type === "edit" || !echo?.to) continue;
    const sentAt = Number(echo.timestamp) ? Number(echo.timestamp) * 1000 : Date.now();
    await pool.query(
      `INSERT INTO wa_handoffs (tenant_id, phone, until) SELECT id, $2, $3 FROM tenants WHERE whatsapp_phone_number_id = $1
       ON CONFLICT (tenant_id, phone) DO UPDATE SET until = GREATEST(wa_handoffs.until, EXCLUDED.until)`,
      [phoneNumberId, digitsOnly(String(echo.to)), new Date(sentAt + HANDOFF_MS)]
    );
  }
}

export async function isHandedOff(tenantId: string, phone: string): Promise<boolean> {
  const r = await pool.query("SELECT 1 FROM wa_handoffs WHERE tenant_id = $1 AND phone = $2 AND until > now()", [tenantId, digitsOnly(phone)]);
  return (r.rowCount ?? 0) > 0;
}

/** `account_update`: the clinic removed us, the number went offline, or Meta banned or restored the account. */
export async function applyAccountUpdate(entryId: string | undefined, value: any): Promise<void> {
  const wabaId = value?.waba_info?.waba_id ?? entryId;
  if (!wabaId) return;
  let status: "removed" | "offline" | "banned" | null;
  let only: string | null = null; // a recovery clears only the state it recovers from
  switch (value?.event) {
    case "PARTNER_REMOVED":
    case "PARTNER_APP_UNINSTALLED":
    case "ACCOUNT_DELETED":
      status = "removed";
      break;
    case "ACCOUNT_OFFBOARDED":
      status = "offline";
      break;
    case "ACCOUNT_RECONNECTED":
      status = null;
      only = "offline";
      break;
    case "DISABLED_UPDATE": {
      const ban = value.ban_info?.waba_ban_state;
      if (ban === "DISABLE") status = "banned";
      else if (ban === "REINSTATE") [status, only] = [null, "banned"];
      else return;
      break;
    }
    default:
      return;
  }
  const r = await pool.query("UPDATE tenants SET whatsapp_status = $2 WHERE whatsapp_waba_id = $1 AND ($3::text IS NULL OR whatsapp_status = $3)", [String(wabaId), status, only]);
  if (r.rowCount) console.warn(`[whatsapp] account ${wabaId}: ${value.event}`);
  clearCredentialCache();
}
