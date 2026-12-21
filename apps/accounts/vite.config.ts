import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { securityHeaders } from "./headers.ts";
import { clientMetadata } from "./src/protocol.ts";

const issuer = new URL(process.env.VITE_AUTH_ORIGIN ?? "https://triad-auth.wgw.lol");
const metadata = JSON.stringify(clientMetadata(`https://app.${issuer.host}`));

export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    tailwindcss(),
    tanstackStart({ spa: { enabled: true, prerender: { outputPath: "/index.html" } } }),
    react(),
    {
      name: "accounts-metadata",
      applyToEnvironment: (environment) => environment.name === "client",
      generateBundle() {
        this.emitFile({ type: "asset", fileName: "client.json", source: metadata });
      },
      configureServer(server) {
        server.middlewares.use("/client.json", (req, res) => {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(clientMetadata(`http://${req.headers.host}`)));
        });
      },
    },
    {
      // The prerendered shell holds the only inline scripts, so the policy is written after it.
      name: "accounts-headers",
      enforce: "post",
      buildApp: {
        order: "post",
        async handler(builder) {
          const directory = builder.environments.client?.config.build.outDir ?? "dist/client";
          const html = await readFile(join(directory, "index.html"), "utf-8");
          await writeFile(join(directory, "_headers"), securityHeaders(html, issuer.origin));
        },
      },
    },
  ],
});
