import alchemy from "alchemy";
import { Assets, D1Database, Worker } from "alchemy/cloudflare";
import { CloudflareStateStore } from "alchemy/state";

const stageIndex = process.argv.indexOf("--stage");
const stage = stageIndex === -1 ? process.env.STAGE : process.argv[stageIndex + 1];
if (!stage || !/^(prod|nightly|pr-[1-9]\d*)$/.test(stage)) {
  throw new Error("Specify --stage prod, nightly or pr-N");
}

const preview = stage.startsWith("pr-");
if (!preview && process.argv.includes("--destroy")) {
  throw new Error("Only preview stages can be destroyed");
}

const app = await alchemy("triad-auth", {
  stage,
  stateStore: (scope) => new CloudflareStateStore(scope),
});

const name = stage === "prod" ? "triad-auth" : `triad-auth-${stage}`;
const host = stage === "prod" ? "triad-auth.wgw.lol" : "nightly.triad-auth.wgw.lol";
const issuer = preview ? `${stage}.${host}` : host;
const secrets = {
  BETTER_AUTH_SECRET: alchemy.secret.env("BETTER_AUTH_SECRET"),
  IDENTIFIER_SECRET: alchemy.secret.env("IDENTIFIER_SECRET"),
  RATE_LIMIT_SECRET: alchemy.secret.env("RATE_LIMIT_SECRET"),
  ENCRYPTION_SECRETS: alchemy.secret.env("ENCRYPTION_SECRETS"),
  GOOGLE_CLIENT_ID: alchemy.secret.env("GOOGLE_CLIENT_ID"),
  GOOGLE_CLIENT_SECRET: alchemy.secret.env("GOOGLE_CLIENT_SECRET"),
  GITHUB_CLIENT_ID: alchemy.secret.env("GITHUB_CLIENT_ID"),
  GITHUB_CLIENT_SECRET: alchemy.secret.env("GITHUB_CLIENT_SECRET"),
  TWITTER_CLIENT_ID: alchemy.secret.env("TWITTER_CLIENT_ID"),
  TWITTER_CLIENT_SECRET: alchemy.secret.env("TWITTER_CLIENT_SECRET"),
  AGENTID_CLIENT_ID: alchemy.secret.env("AGENTID_CLIENT_ID"),
  AGENTID_CLIENT_SECRET: alchemy.secret.env("AGENTID_CLIENT_SECRET"),
  ...(stage === "prod" ? {} : { OAUTH_PROXY_SECRET: alchemy.secret.env("OAUTH_PROXY_SECRET") }),
};

const database = await D1Database("database", {
  name: `${name}-issuer-v2`,
  migrationsDir: "apps/site/migrations",
  adopt: false,
  delete: preview,
});

await Worker("issuer", {
  name,
  domains: [issuer],
  url: false,
  previewSubdomains: false,
  // Next to the database, in Virginia. Each request runs several queries. Assets stay at the edge.
  placement: { region: "aws:us-east-1" },
  compatibilityDate: "2026-07-09",
  compatibilityFlags: [
    "nodejs_compat",
    "global_fetch_strictly_public",
    "webcrypto_modern_algorithms",
  ],
  entrypoint: "apps/site/src/index.ts",
  bindings: {
    ...secrets,
    AUTH_ORIGIN: `https://${issuer}`,
    // The live verification runs its flows at once against a preview, so a preview has no rate limits.
    ...(preview ? { RATE_LIMITS: "off" } : {}),
    DB: database,
    ASSETS: await Assets({ path: "apps/site/dist" }),
  },
  assets: {
    run_worker_first: [
      "/api",
      "/api/*",
      "!/api/docs/*",
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/*",
      "/.well-known/oauth-authorization-server/*",
      "/.well-known/openid-configuration/*",
    ],
    html_handling: "drop-trailing-slash",
    not_found_handling: "404-page",
  },
});

await Worker("accounts", {
  name: `${name}-accounts`,
  domains: [`app.${issuer}`],
  adopt: false,
  url: false,
  previewSubdomains: false,
  compatibilityDate: "2026-07-09",
  script: "export default { fetch(request, env) { return env.ASSETS.fetch(request) } }",
  bindings: { ASSETS: await Assets({ path: "apps/accounts/dist/client" }) },
  assets: { not_found_handling: "single-page-application" },
});

// Once a stage replaces a resource, Alchemy 0.94 records it in the state of the app. Finalizing the app
// then deletes every recorded stage except this one, so finalize only this stage.
const scope = app.children.get(stage);
if (!scope) {
  throw new Error(`Alchemy has no scope for stage ${stage}`);
}
await scope.finalize();
