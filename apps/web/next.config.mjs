import { fileURLToPath } from "node:url";
const config = {
  outputFileTracingRoot: fileURLToPath(new URL("../../", import.meta.url)),
  transpilePackages: ["@archie/model", "@archie/editor"],
  reactStrictMode: true,
  devIndicators: false,
  async headers() {
    const privateHeaders = [
      { key: "Cache-Control", value: "private, no-store" },
      { key: "Referrer-Policy", value: "no-referrer" },
    ];
    return [
      {
        source: "/",
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
      { source: "/auth/:path*", headers: privateHeaders },
      { source: "/api/models/:path*", headers: privateHeaders },
      { source: "/drafts/:path*", headers: privateHeaders },
      {
        source: "/models/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
    ];
  },
  webpack(config) {
    config.module.rules.unshift({
      test: /[/\\]export[/\\]font-data\.js$/,
      enforce: "pre",
      use: fileURLToPath(new URL("../../scripts/diagram-font-loader.cjs", import.meta.url)),
    });
    return config;
  },
};
export default config;
