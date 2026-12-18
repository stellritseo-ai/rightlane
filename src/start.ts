import { createStart, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

const functionErrorMiddleware = createMiddleware({ type: "function" }).server(
  async (ctx: any) => {
    try {
      return await ctx.next();
    } catch (error: any) {
      if (error != null && typeof error === "object" && "statusCode" in error) {
        throw error;
      }
      const fnName = ctx?.serverFnMeta?.name || "serverFn";
      const fnId = ctx?.serverFnMeta?.id || "unknown";
      console.error(`[ServerFn Error] ${fnName} (${fnId}):`, {
        name: error?.name,
        message: error?.message,
        code: error?.code,
        syscall: error?.syscall,
        errno: error?.errno,
        path: error?.path,
        stack: error?.stack,
        cause: error?.cause,
      });
      if (error && typeof error === "object" && ("syscall" in error || "errno" in error)) {
        const extra = [error.code, error.syscall, error.path].filter(Boolean).join(" ");
        const stackTop = typeof error.stack === "string"
          ? error.stack.split("\n").slice(0, 3).map((s: string) => s.trim()).join(" | ")
          : "";
        throw new Error(`${error.message || "System error"} [${fnName}${extra ? `: ${extra}` : ""}]${stackTop ? ` (${stackTop})` : ""}`);
      }
      throw error;
    }
  },
);

export const startInstance = createStart(() => ({
  requestMiddleware: [errorMiddleware],
  functionMiddleware: [functionErrorMiddleware],
}));
