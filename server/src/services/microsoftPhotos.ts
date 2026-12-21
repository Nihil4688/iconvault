// Profile photos of people in the Microsoft organization, read from Microsoft Graph with the app's own credentials, so a colleague's photo shows without them doing anything. Nothing is stored: photos are kept in memory for a while.
//
// Needs MS_CLIENT_SECRET, and on the app registration the application permission User.Read.All (or the narrower ProfilePhoto.Read.All) with admin consent. Without them nobody gets a photo from here and the app shows initials.
import { onlyMicrosoftTenant } from "./organizationService.js";

const SIZE = "64x64";
const BATCH = 20; // Graph's limit for one $batch call.
const HOUR = 60 * 60 * 1000;
const FOUND_FOR = 24 * HOUR;
const MISSING_FOR = HOUR;
const RETRY_AFTER_FAILURE = 5 * 60 * 1000;
// A screen never waits longer than this; photos that arrive later are there the next time.
const MAX_WAIT = 2500;
const MAX_CACHED = 5000;
const MAX_LENGTH = 40_000;

type Account = { provider: string; providerId: string };
type BatchReply = { responses?: { id: string; status: number; body?: unknown }[] };

const cache = new Map<string, { picture: string | null; until: number }>();
let token: { value: string; until: number } | null = null;
let blockedUntil = 0;
let warned = false;

// For tests.
export function resetMicrosoftPhotos(): void {
  cache.clear();
  token = null;
  blockedUntil = 0;
  warned = false;
}

function block(reason: string): void {
  blockedUntil = Date.now() + RETRY_AFTER_FAILURE;
  if (!warned) console.warn(`[photos] Microsoft profile photos are unavailable: ${reason}`);
  warned = true;
}

async function appToken(tenant: string, clientId: string, secret: string): Promise<string> {
  if (token && token.until > Date.now()) return token.value;
  const res = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: "POST",
    body: new URLSearchParams({ client_id: clientId, client_secret: secret, grant_type: "client_credentials", scope: "https://graph.microsoft.com/.default" }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`the app could not sign in to Microsoft (${res.status}). MS_CLIENT_SECRET must be the secret's Value from the Azure portal, not its Secret ID, and must not have expired.`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: body.access_token, until: Date.now() + (body.expires_in - 60) * 1000 };
  return token.value;
}

// Graph answers images inside a batch as base64 text.
function toDataUrl(body: unknown): string | null {
  if (typeof body !== "string" || body.length > MAX_LENGTH || !/^[A-Za-z0-9+/]+={0,2}$/.test(body)) return null;
  if (body.startsWith("/9j/")) return `data:image/jpeg;base64,${body}`;
  if (body.startsWith("iVBORw0KGgo")) return `data:image/png;base64,${body}`;
  return null;
}

async function load(ids: string[], tenant: string, clientId: string, secret: string): Promise<void> {
  try {
    const bearer = await appToken(tenant, clientId, secret);
    for (let at = 0; at < ids.length; at += BATCH) {
      const part = ids.slice(at, at + BATCH);
      const res = await fetch("https://graph.microsoft.com/v1.0/$batch", {
        method: "POST",
        headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
        body: JSON.stringify({ requests: part.map((id, index) => ({ id: String(index), method: "GET", url: `/users/${encodeURIComponent(id)}/photos/${SIZE}/$value` })) }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`Microsoft Graph answered ${res.status}.`);
      for (const reply of ((await res.json()) as BatchReply).responses ?? []) {
        const id = part[Number(reply.id)];
        if (id === undefined) continue;
        if (reply.status === 401 || reply.status === 403) {
          // A new token is needed to notice a permission that is granted later.
          token = null;
          throw new Error("the app registration needs the application permission User.Read.All (or ProfilePhoto.Read.All) with admin consent.");
        }
        // Throttled or failing: ask again next time.
        if (reply.status === 429 || reply.status >= 500) continue;
        const picture = reply.status === 200 ? toDataUrl(reply.body) : null;
        if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value as string);
        cache.set(id, { picture, until: Date.now() + (picture ? FOUND_FOR : MISSING_FOR) });
      }
    }
  } catch (err) {
    block(err instanceof Error ? err.message : String(err));
  }
}

// Photos by provider id, for the Microsoft accounts among `accounts`. Never fails and never takes long.
export async function microsoftPhotos(accounts: Account[]): Promise<Map<string, string>> {
  const ids = [...new Set(accounts.filter((account) => account.provider === "microsoft").map((account) => account.providerId))];
  const tenant = onlyMicrosoftTenant();
  const clientId = (process.env.MS_CLIENT_ID ?? "").trim();
  const secret = (process.env.MS_CLIENT_SECRET ?? "").trim();
  if (ids.length === 0 || !tenant || !clientId || !secret) return new Map();

  const missing = ids.filter((id) => (cache.get(id)?.until ?? 0) <= Date.now());
  if (missing.length > 0 && blockedUntil <= Date.now()) {
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([load(missing, tenant, clientId, secret), new Promise((resolve) => (timer = setTimeout(resolve, MAX_WAIT)))]);
    clearTimeout(timer);
  }
  return new Map(ids.flatMap((id) => {
    const picture = cache.get(id)?.picture;
    return picture ? [[id, picture] as const] : [];
  }));
}

// The same accounts with a picture filled in where they have none of their own.
export async function withPictures<T extends Account & { picture?: string | null }>(accounts: T[]): Promise<T[]> {
  const photos = await microsoftPhotos(accounts.filter((account) => !account.picture));
  return accounts.map((account) => (account.picture ? account : { ...account, picture: photos.get(account.providerId) ?? null }));
}
