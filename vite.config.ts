import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Plugin } from "vite";
import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
// @ts-expect-error JS plugin alongside the TS vite config
import { grokPwaPlugin } from "./scripts/grok-pwa-plugin.mjs";
// @ts-expect-error JS plugin alongside the TS vite config
import { appEnvPlugin } from "./scripts/app-env-plugin.mjs";
import { isMigrationFile } from "./scripts/migration-plan.mjs";

/** The files `src/lib/db.ts` globs — same directory, same non-recursive scope. */
function hasGlobbedMigrations(root: string): boolean {
  try {
    return readdirSync(join(root, "migrations")).some(isMigrationFile);
  } catch {
    return false;
  }
}

/**
 * Finish PGLite bootstrap during dev-server setup (before traffic). Vite awaits
 * async `configureServer` hooks. Production: `src/lib/db` kicks `ensureDbReady`
 * on import.
 *
 * Vite awaiting the hook puts this on time-to-first-render, so an app with no
 * migrations — no schema to apply — skips it entirely rather than paying for a
 * PGLite instance it never queries.
 */
function pgliteBootstrapPlugin(): Plugin {
  return {
    name: "app-builder:pglite-bootstrap",
    apply: "serve",
    async configureServer(server) {
      if (!hasGlobbedMigrations(server.config.root)) return;
      try {
        const mod = (await server.ssrLoadModule("/src/lib/db.ts")) as {
          ensureDbReady?: () => Promise<void>;
        };
        if (typeof mod.ensureDbReady === "function") {
          await mod.ensureDbReady();
        }
      } catch (err) {
        console.error("[app-builder] DB bootstrap failed:", err);
        throw err;
      }
    },
  };
}

function quietKnownBundlerNotes(): Plugin {
  const skip = new Set([
    "MODULE_LEVEL_DIRECTIVE",
    "MISSING_CODE_SPLITTING_GROUP_DEBUG_NAME",
    "EVAL",
  ]);
  const onwarn = (warning: { code?: string }, warn: (warning: { code?: string }) => void) => {
    if (skip.has(warning.code ?? "")) return;
    warn(warning);
  };
  return {
    name: "election-relay:quiet-known-bundler-notes",
    enforce: "post",
    config() {
      return { build: { rollupOptions: { onwarn } } };
    },
    configEnvironment() {
      return { build: { rollupOptions: { onwarn } } };
    },
  };
}

function copyPgliteRuntimePlugin(): Plugin {
  return {
    name: "election-relay:copy-pglite-runtime",
    apply: "build",
    closeBundle() {
      if (this.environment?.name !== "nitro") return;
      const require = createRequire(import.meta.url);
      const sourceDir = dirname(require.resolve("@electric-sql/pglite"));
      const targetDir = join(process.cwd(), ".vercel/output/functions/__server.func/_libs");
      mkdirSync(targetDir, { recursive: true });
      for (const name of ["pglite.data", "pglite.wasm", "initdb.wasm"]) {
        const from = join(sourceDir, name);
        if (!existsSync(from)) throw new Error(`PGLite runtime file is missing: ${from}`);
        copyFileSync(from, join(targetDir, name));
      }
    },
  };
}

function serverOnlyClientStubPlugin(): Plugin {
  const stub = "\0server-only-client-stub";
  const blocked = new Set(["pg", "@electric-sql/pglite"]);
  return {
    name: "election-relay:server-only-client-stub",
    enforce: "pre",
    resolveId(id) {
      if (this.environment?.name !== "client") return;
      const bare = id.split("?")[0] ?? id;
      if (blocked.has(bare) || bare.startsWith("@electric-sql/pglite/") || bare.startsWith("pg/")) return stub;
    },
    load(id) {
      if (id !== stub) return;
      return [
        "export class PGlite { constructor() { throw new Error('Database drivers run only on the server.'); } }",
        "export class Pool { constructor() { throw new Error('Database drivers run only on the server.'); } }",
        "export const types = { setTypeParser() {} };",
        "export default { Pool, types };",
      ].join("\n");
    },
  };
}

function zipAttachmentPlugin(): Plugin {
  const attach = (
    req: { url?: string },
    res: { setHeader: (name: string, value: string) => void },
    next: () => void,
  ) => {
    const pathOnly = (req.url ?? "").split("?", 1)[0] ?? "";
    const name = pathOnly.endsWith("/election-relay-aws.zip")
      ? "election-relay-aws.zip"
      : pathOnly.endsWith("/election-relay-node.zip")
        ? "election-relay-node.zip"
        : pathOnly.endsWith("/election-relay.zip")
          ? "election-relay.zip"
          : "";
    if (name || pathOnly.endsWith("/project-file.html")) {
      res.setHeader("Cache-Control", "no-store");
    }
    if (name) {
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
    }
    next();
  };
  return {
    name: "election-relay-zip-attachment",
    configureServer(server) {
      server.middlewares.use(attach);
    },
    configurePreviewServer(server) {
      server.middlewares.use(attach);
    },
  };
}

/**
 * Live-preview OAuth popup — handled HERE so the agent never has to create a
 * `/auth/popup` route (and cannot break it by scaffolding a React page that
 * paints the full app shell in the popup).
 *
 * `signIn` (client.ts) opens `/auth/popup?providerId=…` in a top-level window.
 * This middleware runs before TanStack Start, calls `handleAuthPopupRequest`,
 * and returns the 302 / completion HTML. Deployed apps do not use the popup
 * (full-page OAuth redirect), so `apply: "serve"` is enough.
 */
function authPopupPlugin(): Plugin {
  return {
    name: "app-builder:auth-popup",
    apply: "serve",
    configureServer(server) {
      // Register immediately (not in a returned post-hook) so we run BEFORE
      // TanStack Start / the SPA HTML fallback. A model-authored
      // `src/routes/auth/popup.tsx` React page must never win this path.
      server.middlewares.use(async (req, res, next) => {
        try {
          const rawUrl = req.url ?? "";
          const pathOnly = rawUrl.split("?", 1)[0] ?? "";
          if (pathOnly !== "/auth/popup") {
            next();
            return;
          }
          if ((req.method ?? "GET").toUpperCase() !== "GET") {
            res.statusCode = 405;
            res.setHeader("content-type", "text/plain; charset=utf-8");
            res.end("Method Not Allowed");
            return;
          }

          const host = String(
            req.headers["x-forwarded-host"] ?? req.headers.host ?? "localhost:8080",
          );
          const proto = String(
            req.headers["x-forwarded-proto"] ??
              ((req.socket as { encrypted?: boolean } | undefined)?.encrypted ? "https" : "http"),
          );
          const requestHeaders = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (value === undefined) continue;
            if (Array.isArray(value)) {
              for (const v of value) requestHeaders.append(key, v);
            } else {
              requestHeaders.set(key, value);
            }
          }
          // Ensure Host is the public preview host so Better Auth's dynamic
          // baseURL / redirect_uri match the popup origin.
          if (!requestHeaders.has("host")) requestHeaders.set("host", host);

          const request = new Request(`${proto}://${host}${rawUrl}`, {
            method: "GET",
            headers: requestHeaders,
          });

          const mod = (await server.ssrLoadModule("/src/lib/auth/popup.server.ts")) as {
            handleAuthPopupRequest: (req: Request) => Promise<Response>;
          };
          const response = await mod.handleAuthPopupRequest(request);

          res.statusCode = response.status;
          // Preserve multiple Set-Cookie headers (OAuth state + session).
          const setCookies =
            typeof response.headers.getSetCookie === "function"
              ? response.headers.getSetCookie()
              : [];
          response.headers.forEach((value, key) => {
            if (key.toLowerCase() === "set-cookie") return;
            res.setHeader(key, value);
          });
          for (const cookie of setCookies) {
            res.appendHeader("set-cookie", cookie);
          }
          const body = Buffer.from(await response.arrayBuffer());
          res.end(body);
        } catch (err) {
          console.error("[app-builder] /auth/popup handler failed:", err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader("content-type", "text/plain; charset=utf-8");
            res.end("auth popup failed");
          }
        }
      });
    },
  };
}

// `0.0.0.0:8080` is the live-preview contract — don't change host/port.
// The dev server starts once `src/router.tsx` and `src/routes/` exist — see
// AGENTS.md § "First scaffold".
export default defineConfig(({ command, isPreview }) => ({
  server: {
    host: "0.0.0.0",
    port: 8080,
    strictPort: true,
  },
  preview: {
    host: "127.0.0.1",
    port: 8081,
    strictPort: true,
  },
  resolve: { tsconfigPaths: true },
  plugins: [
    pgliteBootstrapPlugin(),
    serverOnlyClientStubPlugin(),
    copyPgliteRuntimePlugin(),
    quietKnownBundlerNotes(),
    zipAttachmentPlugin(),
    // Before tanstackStart so /auth/popup never falls through to the SPA.
    authPopupPlugin(),
    // Dev-only /__app-env, read by scripts/check-auth-invariant.mjs.
    appEnvPlugin(),
    // PWA head + ?install=1 tutorial page; runs before Start/Nitro.
    grokPwaPlugin(),
    tailwindcss(),
    tanstackStart(),
    ...(command === "build" || isPreview
      ? [
          nitro({
            preset: "vercel",
            hooks: {
              "rollup:before"(_nitro, config) {
                const output = config?.output;
                const groups = output?.codeSplitting?.groups;
                if (Array.isArray(groups)) {
                  for (const group of groups) {
                    if (group && typeof group.name === "function" && !group.debugName) {
                      group.debugName = "vendor";
                    }
                  }
                }
                const previous = config.onwarn;
                config.onwarn = (warning: { code?: string }, warn: (warning: { code?: string }) => void) => {
                  if (warning.code === "EVAL") return;
                  if (warning.code === "MODULE_LEVEL_DIRECTIVE") return;
                  if (warning.code === "MISSING_CODE_SPLITTING_GROUP_DEBUG_NAME") return;
                  if (typeof previous === "function") previous(warning, warn);
                  else warn(warning);
                };
              },
            },
            // Auto-registers server/middleware/* (the PWA install page +
            // manifest + head-tag middleware). Nitro v3 defaults serverDir to
            // false, so removing this silently unwires /?install=1 on deploys.
            serverDir: "./server",
          }),
        ]
      : []),
    viteReact(),
  ],
}));
