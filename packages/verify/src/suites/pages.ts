import { desktop, phone, type Suite } from "../harness.ts";

// The site, docs and legal pages load, and every interactive screen lives in Accounts only.
export async function pages(suite: Suite): Promise<void> {
  const { issuer, accounts } = suite.stage;
  const tab = await suite.tab();
  // Each load fetches the page again, so a cached copy cannot hide a broken deploy.
  await tab.page.setCacheEnabled(false);
  const paths = [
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

  // Screens are mobile first: a phone shows these, and a desktop shows the landing page.
  const screens = new Set([
    "phone /",
    "phone /docs",
    "phone /docs/account-api",
    "phone /privacy",
    "desktop /",
  ]);

  for (const [size, viewport] of [
    ["phone", phone],
    ["desktop", desktop],
  ] as const) {
    await tab.page.setViewport(viewport);
    for (const path of paths) {
      await suite.step(tab, `${size} ${path} loads`, async () => {
        const response = await tab.page.goto(`${issuer}${path}`, { waitUntil: "networkidle2" });
        if (!response?.ok()) {
          throw new Error(`HTTP ${response?.status()}`);
        }
      });
      if (screens.has(`${size} ${path}`)) {
        await suite.view(tab, `${path} on a ${size}`);
      }
    }
    await suite.step(tab, `${size} Accounts loads`, async () => {
      await tab.goto(`${accounts}/`);
      await tab.see("Sign in with Triad");
    });
    if (size === "phone") {
      await suite.step(tab, "Accounts opens the sign-in page", async () => {
        await tab.press("Sign in with Triad");
        await tab.until(() => location.pathname === "/sign-in");
        await tab.see("Create passkey account");
      });
      await suite.view(tab, "the sign-in page on a phone");
    }
  }

  for (const path of ["/sign-in", "/consent", "/device/verify", "/wallet/authorize"]) {
    await suite.step(tab, `the issuer serves no ${path}`, async () => {
      const response = await tab.page.goto(`${issuer}${path}`, { waitUntil: "domcontentloaded" });
      if (response?.status() !== 404) {
        throw new Error(`HTTP ${response?.status()}`);
      }
    });
  }
}
