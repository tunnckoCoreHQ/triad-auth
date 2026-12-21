import { check, type Flow } from "../harness.ts";
import { json, send } from "../http.ts";

const PAGES = [
  "/",
  "/docs",
  "/docs/sign-in",
  "/docs/device",
  "/docs/key-source",
  "/docs/scopes",
  "/docs/account-api",
  "/terms",
  "/privacy",
];

// Both Workers serve this deploy: the site, docs and legal pages, and the Accounts app. Every
// interactive screen lives in the Accounts app only.
export async function site(flow: Flow): Promise<void> {
  const { stage, trace } = flow;
  const page = async (url: string) => {
    const response = await send(url, { headers: { "cache-control": "no-cache" } }, trace);
    const body = await response.text();
    check(response.status === 200 && body.includes("<html"), `${url}: HTTP ${response.status}`);
  };

  await flow.step("the site, docs and legal pages load", () =>
    Promise.all(PAGES.map((path) => page(`${stage.issuer}${path}`))).then(() => undefined),
  );
  await flow.step("the Accounts app loads and serves its client metadata", async () => {
    await page(`${stage.accounts}/`);
    const client = await json(
      await send(`${stage.accounts}/client.json`, {}, trace),
      "client.json",
    );
    check(
      client.client_id === `${stage.accounts}/client.json`,
      `client.json ${JSON.stringify(client)}`,
    );
  });
  await flow.step("the issuer serves no interactive screen", async () => {
    for (const path of ["/sign-in", "/consent", "/device/verify", "/wallet/authorize"]) {
      const response = await send(`${stage.issuer}${path}`, {}, trace);
      check(response.status === 404, `${path}: HTTP ${response.status}`);
    }
  });
}
