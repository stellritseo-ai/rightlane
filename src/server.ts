// ESM shim: mongoose internally calls require("node:diagnostics_channel") inside a try/catch,
// but in a pure ESM context "require" is not defined at all — causing a ReferenceError that
// crashes module initialization before the catch can handle it. We patch globalThis.require
// with Node's createRequire so these CJS-style internal calls work safely on Vercel.
import { createRequire } from "module";
import { Readable } from "node:stream";
if (typeof globalThis.require === "undefined") {
  (globalThis as any).require = createRequire(import.meta.url);
}

// On LiteSpeed/lsnode (e.g., Hostinger), fd 0 is managed by the parent daemon;
// Node's lazy process.stdin getter calls `new net.Socket({ fd: 0 })` and throws `open EEXIST`,
// which breaks ESM `import "process"` (BuiltinModule.syncExports) used by mongodb/server chunks.
try {
  void process.stdin;
} catch {
  const noopStdin = new Readable({
    read() {
      this.push(null);
    },
  });
  Object.defineProperty(process, "stdin", {
    value: noopStdin,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!body.includes('"unhandled":true') || !body.includes('"message":"HTTPError"')) {
    return response;
  }

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
