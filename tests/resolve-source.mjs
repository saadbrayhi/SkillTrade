import { registerHooks } from "node:module";
import { existsSync } from "node:fs";

registerHooks({
    resolve(specifier, context, resolve) {
        if (specifier.startsWith("@/")) {
            return resolve(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, context);
        }
        if (["next/server", "next/headers", "next/cache"].includes(specifier)) {
            return resolve(`${specifier}.js`, context);
        }
        if (specifier.startsWith(".") && context.parentURL && context.parentURL.includes("/src/")) {
            const target = new URL(`${specifier}.ts`, context.parentURL);
            if (existsSync(target)) return resolve(target.href, context);
        }
        return resolve(specifier, context);
    },
});
