import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { exportLimits } from "@archie/editor/export-contract";
import { diagramExportWriter } from "../src/diagram-export";

const bytes = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg"><text>Archie</text></svg>',
);
const request = { format: "svg", name: "Diagram.svg", bytes } as const;

test("native SVG export writes complete bytes once without replacing an existing output", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-export-publish-"));
  const existing = join(scratch, "Diagram.svg");
  const fresh = join(scratch, "Diagram copy.svg");
  const locks = join(scratch, ".locks");
  let selected = existing;
  try {
    await writeFile(existing, "previous complete export");
    const save = diagramExportWriter({ locks, active: () => true, choose: async () => selected });
    await assert.rejects(save(request), /already exists/i);
    assert.equal(await readFile(existing, "utf8"), "previous complete export");
    selected = fresh;
    assert.equal(await save(request), true);
    assert.deepEqual(await readFile(fresh), Buffer.from(bytes));
    assert.equal(await readFile(existing, "utf8"), "previous complete export");
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});

test("native PDF export preserves the previous file on cancellation and replaces it on retry", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-export-pdf-"));
  const target = join(scratch, "Selected.PDF");
  const previous = Buffer.from("%PDF-1.4\n% previous\nstartxref\n42\n%%EOF\n");
  const pdf = {
    format: "pdf",
    name: "Diagram.pdf",
    bytes: Buffer.from("%PDF-1.4\n% new\nstartxref\n37\n%%EOF\n"),
  } as const;
  let selected: string | null = null;
  let active = true;
  const save = diagramExportWriter({
    locks: join(scratch, ".locks"),
    choose: async () => selected,
    active: () => active,
  });
  try {
    await writeFile(target, previous);
    assert.equal(await save(pdf), false);
    assert.deepEqual(await readFile(target), previous);

    selected = target;
    active = false;
    await assert.rejects(save(pdf), /cancelled/i);
    assert.deepEqual(await readFile(target), previous);

    active = true;
    assert.equal(await save(pdf), true);
    assert.deepEqual(await readFile(target), pdf.bytes);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});

test("native export rejects mismatched extensions or invalid bytes before a file is written", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "archie-export-type-"));
  const model = join(scratch, "Model.archie.yaml");
  try {
    await writeFile(model, "original working model");
    let choices = 0;
    const save = diagramExportWriter({
      locks: join(scratch, ".locks"),
      active: () => true,
      choose: async () => {
        choices++;
        return model;
      },
    });
    await assert.rejects(
      save({ ...request, bytes: new Uint8Array(exportLimits.bytes + 1) }),
      /size/i,
    );
    assert.equal(choices, 0);
    await assert.rejects(save(request), /choose a .svg/i);
    assert.equal(await readFile(model, "utf8"), "original working model");
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});

test("incomplete generated files do not open the native save chooser", async () => {
  let choices = 0;
  const save = diagramExportWriter({
    locks: "unused",
    active: () => true,
    choose: async () => {
      choices++;
      return null;
    },
  });
  for (const [format, bytes] of [
    ["svg", new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><text>Archie')],
    ["pdf", new TextEncoder().encode("%PDF-1.3\n1 0 obj\n")],
    ["png", Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])],
    // A signature and final marker alone are not an image.
    [
      "png",
      Uint8Array.from([
        137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
      ]),
    ],
  ] as const)
    await assert.rejects(save({ format, name: "Diagram." + format, bytes }), /not a complete file/);
  assert.equal(choices, 0);
});
