// Works out which organization a sign-in belongs to. The identity comes from the verified provider token (Microsoft's tenant id, Google's Workspace domain), never from the email address, which can be shared by unrelated people (gmail.com) or differ inside one company.
import type { Types } from "mongoose";
import { isSingleTenantMicrosoft } from "../lib/admins.js";
import Organization from "../models/Organization.js";
import User from "../models/User.js";

// The tenant Microsoft uses for personal accounts (outlook.com, hotmail.com): everyone is in it, so it is not an organization.
const PERSONAL_MICROSOFT_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";

export type OrganizationIdentity = { provider: "google" | "microsoft"; externalId: string; name: string };

export function microsoftOrganization(claims: { tid: string; email: string }, configuredName = process.env.MS_ORGANIZATION_NAME): OrganizationIdentity | null {
  const tenant = claims.tid.trim().toLowerCase();
  if (!tenant || tenant === PERSONAL_MICROSOFT_TENANT) return null;
  // The token has no organization name. Use the configured one, else the first member's email domain.
  const name = (configuredName ?? "").trim() || claims.email.split("@")[1]?.toLowerCase() || "Your organization";
  return { provider: "microsoft", externalId: tenant, name };
}

export function googleOrganization(claims: { hd?: string }): OrganizationIdentity | null {
  const domain = (claims.hd ?? "").trim().toLowerCase();
  return domain ? { provider: "google", externalId: domain, name: domain } : null;
}

// Finds or creates the organization and returns its id; null for people who belong to none.
export async function organizationIdFor(identity: OrganizationIdentity | null): Promise<Types.ObjectId | null> {
  if (!identity) return null;
  const { provider, externalId, name } = identity;
  // A configured name replaces the stored one; a guessed name never does, so it does not change with whoever signs in next.
  const renamed = provider === "microsoft" && (process.env.MS_ORGANIZATION_NAME ?? "").trim() !== "";
  const save = () =>
    Organization.findOneAndUpdate(
      { provider, externalId },
      renamed ? { $set: { name } } : { $setOnInsert: { name } },
      { upsert: true, returnDocument: "after" },
    );
  try {
    return (await save())._id;
  } catch (err) {
    // Two first sign-ins at the same moment: the other one created it.
    if ((err as { code?: number }).code === 11000) return (await save())._id;
    throw err;
  }
}

const TENANT_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// The tenant every Microsoft sign-in comes from, when the app is locked to one. Null when any Microsoft account may sign in, or when the setting is a domain name instead of the tenant id.
export function onlyMicrosoftTenant(): string | null {
  const tenant = (process.env.MS_TENANT_ID ?? "").trim().toLowerCase();
  return isSingleTenantMicrosoft() && TENANT_ID.test(tenant) ? tenant : null;
}

// What people see. The configured name wins at once, without waiting for a sign-in to store it.
export function organizationName(organization: { provider: string; externalId: string; name: string }): string {
  const configured = (process.env.MS_ORGANIZATION_NAME ?? "").trim();
  return configured && organization.provider === "microsoft" && organization.externalId === onlyMicrosoftTenant() ? configured : organization.name;
}

// Gives someone who signed in before organizations existed theirs, without a new sign-in. Only possible for Microsoft accounts of a single-tenant app; Google's domain is known at sign-in only.
export async function ensureOrganization(user: { _id: Types.ObjectId; provider: string; email: string; organizationId?: Types.ObjectId | null }): Promise<void> {
  if (user.organizationId || user.provider !== "microsoft") return;
  const tenant = onlyMicrosoftTenant();
  if (!tenant) return;
  const organizationId = await organizationIdFor(microsoftOrganization({ tid: tenant, email: user.email }));
  if (!organizationId) return;
  await User.updateOne({ _id: user._id }, { $set: { organizationId } }, { timestamps: false });
  user.organizationId = organizationId;
}
