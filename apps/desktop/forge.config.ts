import type { ForgeConfig } from "@electron-forge/shared-types";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
const config: ForgeConfig = {
  packagerConfig: {
    name: "Archie",
    executableName: "Archie",
    appBundleId: "dev.archie.editor",
    asar: false,
    prune: false,
    ignore: [/^\/(?!dist(?:\/|$)|package\.json$)/],
    extendInfo: {
      CFBundleDocumentTypes: [
        {
          CFBundleTypeName: "Archie YAML model",
          CFBundleTypeRole: "Editor",
          LSHandlerRank: "Alternate",
          CFBundleTypeExtensions: ["yaml", "yml", "archie"],
        },
      ],
    },
  },
  hooks: {
    postPackage: async (_config, result) => {
      if (result.platform === "darwin")
        for (const folder of result.outputPaths) {
          const bundle = join(folder, "Archie.app");
          execFileSync("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", bundle]);
          execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", bundle]);
        }
    },
  },
  makers: [
    {
      name: "@electron-forge/maker-dmg",
      platforms: ["darwin"],
      config: { name: "Archie", format: "UDZO" },
    },
    {
      name: "@electron-forge/maker-squirrel",
      platforms: ["win32"],
      config: {
        name: "Archie",
        authors: "Archie",
        description: "Offline C4 drawing editor",
        noMsi: true,
      },
    },
    {
      name: "@electron-forge/maker-deb",
      platforms: ["linux"],
      config: {
        options: {
          name: "archie",
          productName: "Archie",
          maintainer: "Archie",
          description: "Offline C4 drawing editor",
          bin: "Archie",
          mimeType: ["application/yaml", "text/yaml", "application/x-yaml"],
          desktopTemplate: join(__dirname, "packaging/archie.desktop.ejs"),
        },
      },
    },
  ],
};
export default config;
