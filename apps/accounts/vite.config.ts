import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { clientMetadata } from "./src/protocol.ts";

const issuer = new URL(process.env.VITE_AUTH_ORIGIN ?? "https://triad-auth.wgw.lol");
const metadata = JSON.stringify(clientMetadata(`https://app.${issuer.host}`));

export default defineConfig({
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
  ],
});
