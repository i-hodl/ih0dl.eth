/*
  Internal beta utility.
  Normalizes imported Manifold claim payloads into site drop records.
*/

function toLowerAddress(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return /^0x[a-fA-F0-9]{40}$/.test(trimmed) ? trimmed.toLowerCase() : "";
}

function toIntegerOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number.parseInt(String(value), 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeClaimRecord(record) {
  if (!record || typeof record !== "object") return null;

  const claim = {
    id: String(record.id || record.instanceId || record.instance_id || "").trim(),
    instanceId: String(record.instanceId || record.instance_id || "").trim(),
    claimPageUrl: String(record.claimPageUrl || record.claim_page_url || "").trim(),
    contractAddress: toLowerAddress(record.contractAddress || record.contract_address || ""),
    tokenId: toIntegerOrNull(record.tokenId ?? record.token_id),
    tokenType: String(record.tokenType || record.token_type || "ERC721").trim() || "ERC721",
    name: String(record.name || "").trim(),
    description: String(record.description || "").trim(),
    image: String(record.image || "").trim(),
    animationUrl: String(record.animationUrl || record.animation_url || "").trim(),
    price: {
      amount: String(record?.price?.amount ?? "0").trim(),
      currency: String(record?.price?.currency ?? "ETH").trim().toUpperCase() || "ETH"
    },
    supply: {
      total: toIntegerOrNull(record?.supply?.total),
      minted: toIntegerOrNull(record?.supply?.minted)
    },
    sales: {
      enabled: record?.sales?.enabled !== false,
      allowDirectCheckout: record?.sales?.allowDirectCheckout !== false
    },
    status: String(record.status || "draft").trim().toLowerCase() || "draft"
  };

  return claim;
}

function normalizeClaimList(payload) {
  const source = Array.isArray(payload?.claims) ? payload.claims : [];
  return source.map(normalizeClaimRecord).filter(Boolean);
}

if (typeof module !== "undefined") {
  module.exports = {
    normalizeClaimRecord,
    normalizeClaimList
  };
}
