import { Document, isAlias, isCollection, isPair, parseAllDocuments } from "yaml";
import { suppliedTheme, validateModel } from "./schema";
import type { Model } from "./types";
export const MAX_BYTES = 4 * 1024 * 1024;
export const MAX_DEPTH = 32;
function checkTree(root: unknown) {
  const pending = [{ node: root, depth: 1 }];
  while (pending.length) {
    const { node, depth } = pending.pop()!;
    if (depth > MAX_DEPTH) throw Error("model: YAML nesting limit exceeded.");
    if (
      isAlias(node) ||
      (node &&
        typeof node === "object" &&
        (("tag" in node && node.tag) || ("anchor" in node && node.anchor)))
    )
      throw Error("model: YAML tags, aliases and anchors are unsupported.");
    if (isCollection(node))
      for (const child of node.items) pending.push({ node: child, depth: depth + 1 });
    else if (isPair(node)) pending.push({ node: node.key, depth }, { node: node.value, depth });
  }
}
export function encodeModel(model: Model): string {
  const document = new Document(validateModel(model), {
    version: "1.2",
    // Quote text that older YAML readers could coerce, while leaving normal keys readable.
    compat: "yaml-1.1",
    aliasDuplicateObjects: false,
  });
  if (document.directives) document.directives.yaml.explicit = true;
  const yaml = document.toString({ lineWidth: 0 });
  if (new TextEncoder().encode(yaml).length > MAX_BYTES)
    throw Error("model: portable file exceeds 4 MiB.");
  return yaml;
}
export function decodeModel(input: string | Uint8Array): Model {
  if (
    (typeof input === "string" ? new TextEncoder().encode(input).byteLength : input.byteLength) >
    MAX_BYTES
  )
    throw Error("model: portable file exceeds 4 MiB.");
  const source =
    typeof input === "string" ? input : new TextDecoder("utf-8", { fatal: true }).decode(input);
  const docs = parseAllDocuments(source, {
    version: "1.2",
    schema: "core",
    uniqueKeys: true,
    strict: true,
  });
  if (docs.length !== 1) throw Error("model: expected one YAML document.");
  const doc = docs[0];
  if (doc.errors.length || doc.warnings.length || doc.directives?.yaml.version !== "1.2")
    throw Error(
      "model: " +
        (doc.errors[0]?.message || doc.warnings[0]?.message || "unsupported YAML version"),
    );
  checkTree(doc.contents);
  const value: unknown = doc.toJS({ maxAliasCount: 0 });
  if (value && typeof value === "object" && "format" in value && value.format === "archie-model") {
    if ("version" in value && typeof value.version === "number" && value.version !== 1)
      throw Error("version: this release cannot open model version " + value.version + ".");
    if (
      "theme" in value &&
      typeof value.theme === "string" &&
      value.theme !== "archie-light-1" &&
      !suppliedTheme.safeParse(value.theme).success
    )
      throw Error("theme: this model uses a rendition version this release cannot open.");
  }
  return validateModel(value);
}
