import { defineConfig } from "blume";

const accounts = process.env.PUBLIC_ACCOUNTS_ORIGIN ?? "https://app.triad-auth.wgw.lol";
const issuer = accounts.replace("://app.", "://");

export default defineConfig({
  title: "Triad",
  description: "Sign in people and agents with Triad and call the account API.",
  logo: { text: "Triad", href: issuer },
  variables: { issuer },
  theme: {
    accent: "oklch(0.72 0.19 38)",
    background: { dark: "oklch(0.08 0 0)" },
    radius: "none",
    mode: "dark",
    toggle: false,
    fonts: {
      display: { name: "Archivo", weights: [500, 700, 800] },
      body: { name: "Archivo", weights: [400, 500, 600] },
      mono: "jetbrains-mono",
    },
  },
  navigation: {
    sidebar: ["/", "/sign-in", "/scopes", "/device", "/key-source", "/account-api"],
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
  deployment: { site: issuer, base: "/docs" },
});
