import { existsSync, readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * Lets plain Node load this app's server modules: extensionless imports,
 * `server-only`, and `next/*`. `replacements` maps an absolute module path
 * without its extension to a stand-in file URL, for tests.
 */
export function registerNextServerHooks(replacements = new Map()) {
  return registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "server-only") {
        return { url: "data:text/javascript,", shortCircuit: true };
      }
      if (/^next\/(server|headers)$/.test(specifier)) {
        return nextResolve(`${specifier}.js`, context);
      }
      if (/^\.{1,2}\//.test(specifier) && context.parentURL?.startsWith("file:")) {
        const path = fileURLToPath(new URL(specifier, context.parentURL));
        const replacement = replacements.get(path.replace(/\.ts$/, ""));
        if (replacement) return nextResolve(replacement, context);
        if (!existsSync(path) || !/\.[a-z]+$/.test(path)) {
          for (const suffix of [".ts", ".tsx", "/index.ts"]) {
            if (existsSync(path + suffix)) {
              return nextResolve(pathToFileURL(path + suffix).href, context);
            }
          }
        }
      }
      return nextResolve(specifier, context);
    },
    // Some app modules use parameter properties, which plain stripping rejects.
    load(url, context, nextLoad) {
      if (!url.startsWith("file:") || !url.endsWith(".ts")) {
        return nextLoad(url, context);
      }
      return {
        format: "module",
        shortCircuit: true,
        source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), "utf8"), {
          mode: "transform",
        }),
      };
    },
  });
}
