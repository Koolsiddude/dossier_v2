import "server-only";

import { createHash } from "node:crypto";
import { z } from "zod";

import { GoogleError } from "@/lib/google/errors";
import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret, type SecretKind } from "@/lib/secrets";
import { loadSettings, saveSettings } from "@/lib/settings-data";

export const authority = "https://login.microsoftonline.com/consumers/oauth2/v2.0";
export function outlookScope(mail: boolean) {
  return "offline_access https://graph.microsoft.com/Calendars.ReadWrite" + (mail ? " https://graph.microsoft.com/Mail.Read" : "");
}
export const callback = "/api/outlook/callback";
export const graph = "https://graph.microsoft.com/v1.0/me";
const clientKey: SecretKind = { purpose: "outlook-account", associatedData: "dossier outlook client v1" };
const accountKey: SecretKind = { purpose: "outlook-account", associatedData: "dossier outlook tokens v1" };
export const clientSchema = z.object({ id: z.guid(), secret: z.string().trim().min(1).max(1024) });
const accountSchema = z.object({ calendarId: z.string(), refresh: z.string(), access: z.string(), expires: z.number(), mail: z.boolean().default(false) });
type Account = z.infer<typeof accountSchema>;
const reconnect = () => new GoogleError("revoked", "Reconnect your personal account in Settings → Outlook Calendar.");

export async function saveClient(client: z.infer<typeof clientSchema>) {
  await saveSettings({ outlookClientEnc: encryptSecret(clientKey, JSON.stringify(client)) });
}

export function clientFrom(stored: string) {
  return clientSchema.parse(JSON.parse(decryptSecret(clientKey, stored)));
}

function accountFrom(stored: string) {
  return accountSchema.parse(JSON.parse(decryptSecret(accountKey, stored)));
}

export function calendarOf(stored: string) {
  return accountFrom(stored).calendarId;
}

export function mailEnabled(stored: string | null) {
  return Boolean(stored && accountFrom(stored).mail);
}

async function request(url: string, init: RequestInit) {
  const timeout = AbortSignal.timeout(12_000);
  try {
    return await fetch(url, { ...init, cache: "no-store", redirect: "error", signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
  } catch {
    throw new GoogleError("unavailable", "Could not reach Microsoft. Check your connection and try again.");
  }
}

async function tokens(client: string, grant: Record<string, string>, mail: boolean) {
  const { id, secret } = clientFrom(client);
  const response = await request(`${authority}/token`, {
    method: "POST",
    body: new URLSearchParams({ client_id: id, client_secret: secret, scope: outlookScope(mail), ...grant }),
  });
  if (!response.ok) throw reconnect();
  const result = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1).optional(), expires_in: z.number(), scope: z.string().optional() }).parse(await response.json());
  if (mail && !result.scope?.split(/\s+/).some((name) => /^(https:\/\/graph\.microsoft\.com\/)?Mail\.Read$/i.test(name))) throw reconnect();
  return result;
}

export async function connectOutlook(code: string, verifier: string, redirect: string, client: string, mail = false) {
  const result = await tokens(client, { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirect }, mail);
  if (!result.refresh_token) throw reconnect();
  const response = await request(`${graph}/calendar?$select=id,canEdit`, { headers: { Authorization: `Bearer ${result.access_token}` } });
  if (!response.ok) throw reconnect();
  const calendar = z.object({ id: z.string().min(1), canEdit: z.literal(true) }).parse(await response.json());
  const account: Account = {
    mail,
    calendarId: `outlook:${createHash("sha256").update(calendar.id).digest("hex")}`,
    access: result.access_token,
    refresh: result.refresh_token,
    expires: Date.now() + result.expires_in * 1000,
  };
  const saved = await loadSettings();
  if (saved.outlookClientEnc !== client || (saved.outlookAccountEnc && calendarOf(saved.outlookAccountEnc) !== account.calendarId)) throw reconnect();
  await saveSettings({ outlookAccountEnc: encryptSecret(accountKey, JSON.stringify(account)) });
}

// A refresh must not undo a disconnect, or overwrite a newer credential.
async function renew(client: string, stored: string, account: Account) {
  const result = await tokens(client, { grant_type: "refresh_token", refresh_token: account.refresh }, account.mail);
  const updated = { ...account, access: result.access_token, refresh: result.refresh_token ?? account.refresh, expires: Date.now() + result.expires_in * 1000 };
  const { count } = await prisma.setting.updateMany({
    where: { key: "outlookAccountEnc", value: stored },
    data: { value: encryptSecret(accountKey, JSON.stringify(updated)) },
  });
  if (!count) throw reconnect();
  return updated.access;
}

const refreshing = new Map<string, Promise<string>>();

async function accessToken(calendarId: string, mail: boolean, rejected?: string) {
  const { outlookClientEnc: client, outlookAccountEnc: stored } = await loadSettings();
  if (!client || !stored) throw reconnect();
  const account = accountFrom(stored);
  if (calendarId !== account.calendarId || (mail && !account.mail)) throw reconnect();
  if (account.expires > Date.now() + 60_000 && account.access !== rejected) return account.access;
  const running = refreshing.get(stored);
  if (running) return running;
  const promise = renew(client, stored, account).finally(() => refreshing.delete(stored));
  refreshing.set(stored, promise);
  return promise;
}

export async function graphRequest(calendarId: string, url: string, init: RequestInit = {}) {
  if (!url.startsWith(`${graph}/`)) throw new GoogleError("unavailable", "Invalid Outlook calendar address.");
  const mail = url.startsWith(`${graph}/mailFolders/inbox/messages`);
  if (mail && (init.method ?? "GET") !== "GET") throw new GoogleError("scope", "Outlook mail is read-only.");
  const prefer = mail ? 'outlook.body-content-type="text"' : 'outlook.timezone="UTC", IdType="ImmutableId"';
  const send = (token: string) => request(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, Prefer: prefer, "Content-Type": "application/json" },
  });
  const token = await accessToken(calendarId, mail);
  let response = await send(token);
  if (response.status === 401) response = await send(await accessToken(calendarId, mail, token));
  if (response.status === 401 || response.status === 403) throw reconnect();
  if (!response.ok && response.status !== 404) {
    throw new GoogleError("unavailable", `Outlook calendar request failed (${response.status}). Try again later.`);
  }
  return response;
}
