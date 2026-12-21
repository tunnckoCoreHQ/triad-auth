import type { AstroIntegration } from "astro";
import { defineConfig } from "blume";
import { cloudflare } from "blume/deploy";

const accounts = process.env.PUBLIC_ACCOUNTS_ORIGIN ?? "https://app.triad-auth.wgw.lol";
const issuer = accounts.replace("://app.", "://");

// The site Content-Security-Policy allows no inline script or stylesheet outside the docs.
const strictBuild = {
  name: "triad-strict-build",
  hooks: {
    "astro:config:setup": ({ updateConfig }) => {
      updateConfig({
        build: { inlineStylesheets: "never" },
        vite: {
          build: { assetsInlineLimit: 0 },
          define: {
            "import.meta.env.COMMIT_SHA": JSON.stringify(process.env.COMMIT_SHA ?? "local"),
          },
        },
      });
    },
  },
} satisfies AstroIntegration;

export default defineConfig({
  title: "Triad",
  description: "Sign in people and agents with Triad and call the account API.",
  logo: { text: "Triad", href: issuer },
  basePath: "/docs",
  content: {
    root: "docs",
    exclude: ["adr/**"],
    pages: "src/pages",
  },
  integrations: [strictBuild],
  variables: { issuer, accounts },
  theme: {
    accent: "oklch(0.72 0.19 38)",
    background: { dark: "oklch(0.08 0 0)" },
    radius: "none",
    mode: "dark",
    toggle: false,
    fonts: { display: "inter", body: "inter", mono: "jetbrains-mono" },
  },
  navigation: {
    sidebar: ["/", "/sign-in", "/scopes", "/device", "/key-source", "/account-api", "/mcp-servers"],
    cta: { href: accounts, label: "Sign in" },
  },
  footer: {
    links: [
      { label: "Home", href: issuer },
      { label: "Privacy", href: `${issuer}/privacy` },
      { label: "Terms", href: `${issuer}/terms` },
      { label: "Source", href: "https://github.com/tunnckoCoreHQ/triad-auth" },
    ],
  },
  deployment: cloudflare({ output: "static", site: issuer }),
});
