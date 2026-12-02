import type { NextConfig } from "next";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const config: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@verdict/core"],
  webpack: (cfg) => {
    cfg.resolve = cfg.resolve ?? {};
    // @verdict/core is a TS workspace package with Node-style ".js" specifiers
    // inside its source; map those to the .ts files for webpack.
    cfg.resolve.extensionAlias = {
      ".js": [".ts", ".tsx", ".js", ".jsx"],
    };
    cfg.resolve.fallback = {
      ...(cfg.resolve.fallback ?? {}),
      buffer: require.resolve("buffer/"),
      process: require.resolve("process/browser"),
      // @anchor-lang/core's browser build has one dead code path that reads a
      // local wallet file; it is never executed in the browser.
      fs: false,
    };
    const webpack = require("webpack");
    cfg.plugins.push(
      new webpack.ProvidePlugin({
        Buffer: ["buffer", "Buffer"],
        process: "process/browser",
      })
    );
    return cfg;
  },
};

export default config;
