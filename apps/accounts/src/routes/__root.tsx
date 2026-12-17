import { ClientOnly, HeadContent, Outlet, Scripts, createRootRoute } from "@tanstack/react-router";
import { createAgent, registerTools } from "@ui-sdk/react/agent";
import { ArrowUpRight } from "lucide-react";
import { useEffect } from "react";

import { origin } from "../auth";

import style from "../style.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "referrer", content: "no-referrer" },
      { name: "theme-color", content: "oklch(0.08 0 0)" },
      // Without a nonce, UI SDK adds its CSS as constructed style sheets, which the policy allows.
      { property: "csp-nonce" },
      { title: "Accounts | Triad" },
    ],
    links: [
      { rel: "stylesheet", href: style },
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
    ],
  }),
  component: Shell,
});

export const HEADER_SLOT = "header-account";

const stage = /^(nightly|pr-\d+)\./.exec(new URL(origin).host)?.[1];

function Shell() {
  // A browser agent may do what the person can. The browser decides when to ask the person first.
  useEffect(() => registerTools(createAgent(), { allow: () => true }), []);
  // A deploy removes the files of the version this tab still runs. Loading the page again gets the new one.
  useEffect(() => {
    const reload = () => location.reload();
    window.addEventListener("vite:preloadError", reload);

    return () => window.removeEventListener("vite:preloadError", reload);
  }, []);

  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body className="flex min-h-svh flex-col font-sans antialiased has-[[data-sections]]:max-lg:pb-16">
        <header className="border-rule mx-auto flex w-full max-w-6xl items-center gap-3 border-b px-4 py-3 sm:px-6">
          <a
            className="hover:text-signal text-3xl leading-none font-black tracking-tighter"
            href={origin}
          >
            triad<span className="text-signal">/</span>
          </a>
          <span className="text-muted font-mono text-xs tracking-widest uppercase max-sm:hidden">
            Accounts
          </span>
          {stage && (
            <span className="border-signal text-signal border px-1.5 py-0.5 font-mono text-xs uppercase">
              {stage}
            </span>
          )}
          <div className="ml-auto flex min-w-0 items-center gap-2 sm:gap-3">
            <a
              className="hover:text-signal flex min-h-11 items-center gap-1 px-2 text-sm"
              href={`${origin}/docs`}
            >
              Docs <ArrowUpRight className="size-4" />
            </a>
            {/* A signed-in page puts its account here. */}
            <div id={HEADER_SLOT} className="contents" />
          </div>
        </header>
        <main className="mx-auto grid w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-10">
          <ClientOnly>
            <Outlet />
          </ClientOnly>
        </main>
        <footer className="border-rule text-muted mx-auto flex w-full max-w-6xl flex-wrap gap-x-5 gap-y-2 border-t px-4 py-5 text-sm sm:px-6">
          <a className="hover:text-signal" href={`${origin}/privacy`}>
            Privacy
          </a>
          <a className="hover:text-signal" href={`${origin}/terms`}>
            Terms
          </a>
          <a className="hover:text-signal ml-auto" href={origin}>
            Triad Auth ↗
          </a>
        </footer>
        <Scripts />
      </body>
    </html>
  );
}
