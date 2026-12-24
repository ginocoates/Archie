import { build } from "esbuild";
import { copyFile, mkdir, appendFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import "./native.mjs";
import fontLoader from "../../../scripts/diagram-font-loader.cjs";
const desktop = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(desktop, "dist");
for (const name of ["main", "preload"]) {
  await build({
    absWorkingDir: desktop,
    entryPoints: ["src/" + name + ".ts"],
    bundle: true,
    platform: "node",
    target: "node22",
    external: ["electron"],
    outfile: "dist/" + name + ".cjs",
  });
}
await build({
  absWorkingDir: desktop,
  entryPoints: ["src/renderer.tsx"],
  bundle: true,
  platform: "browser",
  target: "chrome130",
  jsx: "automatic",
  plugins: [
    {
      name: "archie-export-font",
      setup(builder) {
        builder.onLoad({ filter: /[/\\]export[/\\]font-data\.js$/ }, () => ({
          contents: fontLoader.diagramFontSource(),
          loader: "js",
        }));
      },
    },
  ],
  define: { "process.env.NODE_ENV": '"production"' },
  outfile: "dist/renderer.js",
});
await copyFile(join(desktop, "src/index.html"), join(dist, "index.html"));
await mkdir(join(dist, "fonts"), { recursive: true });
const fonts = join(desktop, "../../packages/editor/assets/japanese");
for (const f of ["BIZUDGothic-Regular.ttf", "OFL.txt"])
  await copyFile(join(fonts, f), join(dist, "fonts", f));
const sketch = join(desktop, "../../packages/editor/assets/handwriting");
await copyFile(
  join(sketch, "ShantellSans-Informal-Regular.ttf"),
  join(dist, "fonts", "ShantellSans-Informal-Regular.ttf"),
);
await copyFile(join(sketch, "OFL.txt"), join(dist, "fonts", "ShantellSans-OFL.txt"));
await copyFile(
  join(desktop, "../../packages/editor/assets/icons/LICENSE.lucide.txt"),
  join(dist, "LICENSE.lucide.txt"),
);
await appendFile(
  join(dist, "renderer.css"),
  '\n@font-face{font-family:ArchieJP;src:url("./fonts/BIZUDGothic-Regular.ttf") format("truetype");font-display:block}\n@font-face{font-family:ArchieSketch;src:url("./fonts/ShantellSans-Informal-Regular.ttf") format("truetype");font-display:block}\n',
);
