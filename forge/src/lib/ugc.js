import api from "@forge/api";
import { kvs } from "@forge/kvs";
import { normaliseBaseUrl } from "./text.js";

/**
 * Client for the UGC Market agent API (/api/v1). The base URL and API key live in Forge secret
 * storage for this installation; admins set them on the settings page.
 */

const CONFIG_KEY = "ugc-config";

export class NotConnectedError extends Error {
  constructor() {
    super("UGC Market isn't connected. An admin needs to add the UGC Market URL and API key on the app's settings page.");
  }
}

export class UgcApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/**
 * Settings saved on this site win. Otherwise fall back to the app's default connection, set with
 * encrypted Forge variables (UGC_BASE_URL, UGC_API_KEY), so a fresh install works with no setup.
 */
export async function getConfig() {
  const saved = await kvs.getSecret(CONFIG_KEY);
  if (saved) return { ...saved, source: "site" };
  const baseUrl = normaliseBaseUrl(process.env.UGC_BASE_URL ?? "");
  const apiKey = String(process.env.UGC_API_KEY ?? "").trim();
  if (baseUrl && apiKey.startsWith("ugcm_")) return { baseUrl, apiKey, source: "default" };
  return null;
}

export async function clearConfig() {
  await kvs.deleteSecret(CONFIG_KEY);
}

export async function saveConfig({ baseUrl, apiKey }) {
  const url = normaliseBaseUrl(baseUrl);
  if (!url) throw new UgcApiError("Enter the UGC Market URL, starting with https://", 400);
  const current = await kvs.getSecret(CONFIG_KEY);
  const key = String(apiKey ?? "").trim() || current?.apiKey;
  if (!key || !key.startsWith("ugcm_")) throw new UgcApiError("Enter a UGC Market API key (it starts with ugcm_). Create one under Settings → Agent access.", 400);
  await kvs.setSecret(CONFIG_KEY, { baseUrl: url, apiKey: key });
  return { baseUrl: url, keyPrefix: key.slice(0, 11) };
}

export async function ugc(path, { method = "GET", body, config } = {}) {
  const cfg = config ?? (await getConfig());
  if (!cfg) throw new NotConnectedError();
  const res = await api.fetch(`${cfg.baseUrl}${path}`, {
    method,
    headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON error page */
  }
  if (!res.ok) throw new UgcApiError(data?.error ?? `UGC Market answered ${res.status}.`, res.status);
  return data;
}

export const ugcApi = {
  searchCreators: (q = {}) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
    return ugc(`/api/v1/creators?${p}`);
  },
  listBriefs: () => ugc("/api/v1/briefs"),
  getBrief: (id) => ugc(`/api/v1/briefs/${encodeURIComponent(id)}`),
  draftFromDocument: (body) => ugc("/api/v1/briefs/from-document", { method: "POST", body }),
  applicationAction: (id, action, extra = {}) =>
    ugc(`/api/v1/applications/${encodeURIComponent(id)}`, { method: "POST", body: { action, ...extra } }),
};
