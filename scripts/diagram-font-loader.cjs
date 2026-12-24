const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");

const fonts = [
  {
    embedded: "embedded",
    licence: "licence",
    dir: "../packages/editor/assets/japanese",
    file: "BIZUDGothic-Regular.ttf",
  },
  {
    embedded: "sketchEmbedded",
    licence: "sketchLicence",
    dir: "../packages/editor/assets/handwriting",
    file: "ShantellSans-Informal-Regular.ttf",
  },
].map((font) => ({
  ...font,
  fontPath: resolve(__dirname, font.dir, font.file),
  licencePath: resolve(__dirname, font.dir, "OFL.txt"),
}));

function diagramFontSource() {
  return fonts
    .map(({ embedded, licence, fontPath, licencePath }) => {
      const uri = "data:font/ttf;base64," + readFileSync(fontPath).toString("base64");
      return `export const ${embedded} = ${JSON.stringify(uri)};\nexport const ${licence} = ${JSON.stringify(readFileSync(licencePath, "utf8"))};\n`;
    })
    .join("");
}
module.exports = function () {
  for (const { fontPath, licencePath } of fonts) {
    this.addDependency(fontPath);
    this.addDependency(licencePath);
  }
  return diagramFontSource();
};
module.exports.diagramFontSource = diagramFontSource;
