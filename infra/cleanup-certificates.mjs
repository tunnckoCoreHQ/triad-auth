const stage = process.argv[2];
if (!/^pr-[1-9]\d*$/.test(stage)) {
  throw new Error("Expected a preview stage pr-N");
}

const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!account || !token) {
  throw new Error("Missing Cloudflare credentials");
}

async function cloudflare(path, method = "GET") {
  const response = await fetch(`https://api.cloudflare.com/client/v4/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await response.json();
  if (!response.ok || !body.success) {
    throw new Error(`Cloudflare ${method} failed (HTTP ${response.status})`);
  }
  return body;
}

async function list(path, query = {}) {
  const items = [];
  for (let page = 1; ; page++) {
    const search = new URLSearchParams({ ...query, page: String(page) });
    const { result, result_info } = await cloudflare(`${path}?${search}`);
    items.push(...result);
    if (!result.length || items.length >= (result_info?.total_count ?? 0)) {
      return items;
    }
  }
}

const zoneName = "wgw.lol";
const issuer = `${stage}.nightly.triad-auth.${zoneName}`;
const workers = new Set([`triad-auth-${stage}`, `triad-auth-${stage}-accounts`]);
const database = `triad-auth-${stage}-issuer-v2`;
const isPreviewHost = (host) => host === issuer || host.endsWith(`.${issuer}`);

const zones = await list("zones", { name: zoneName, "account.id": account });
if (zones.length !== 1) {
  throw new Error(`Expected exactly one ${zoneName} zone`);
}
const zone = zones[0].id;

const scripts = await list(`accounts/${account}/workers/scripts`);
if (scripts.some(({ id }) => workers.has(id))) {
  throw new Error("Preview Worker still exists after teardown");
}
const databases = await list(`accounts/${account}/d1/database`, { name: database });
if (databases.some(({ name }) => name === database)) {
  throw new Error("Preview D1 still exists after teardown");
}
const domains = await list(`accounts/${account}/workers/domains`, { zone_id: zone });
if (domains.some(({ hostname }) => isPreviewHost(hostname))) {
  throw new Error("Preview domain still attached after teardown");
}

const path = `zones/${zone}/ssl/certificate_packs`;
const packs = await list(path, { status: "all" });
for (const pack of packs) {
  const hosts = pack.hosts.filter((host) => host !== zoneName);
  if (pack.type !== "advanced" || !hosts.length || !hosts.every(isPreviewHost)) {
    continue;
  }

  // Detaching the Custom Domain already schedules the deletion of its certificate.
  if (pack.status === "pending_deletion" || pack.status === "deleted") {
    console.log(`Cloudflare is removing the certificate for ${hosts.join(", ")}`);
    continue;
  }

  await cloudflare(`${path}/${pack.id}`, "DELETE");
  console.log(`Removed preview certificate for ${hosts.join(", ")}`);
}
