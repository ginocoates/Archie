import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const env = { ...process.env };
for (const key of [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_COMMON_DIR",
  "GIT_PREFIX",
  "HUSKY",
  "HUSKY_SKIP_HOOKS",
])
  delete env[key];

async function sandbox(t) {
  const folder = await mkdtemp(join(tmpdir(), "archie-pre-commit-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const run = (command, args, success = true) => {
    const result = spawnSync(command, args, {
      cwd: folder,
      env,
      encoding: "utf8",
      shell: command === "pnpm" && process.platform === "win32",
    });
    if (result.error) throw result.error;
    const output = result.stdout + result.stderr;
    if (success) assert.equal(result.status, 0, output);
    else assert.notEqual(result.status, 0, output);
    return success ? result.stdout : output;
  };
  const git = (...args) => run("git", args);
  git("init", "--quiet");
  git("config", "user.name", "Archie pre-commit test");
  git("config", "user.email", "archie-test@example.invalid");
  git("config", "commit.gpgSign", "false");
  for (const path of [
    "package.json",
    ".lintstagedrc.json",
    ".prettierrc.json",
    ".prettierignore",
    "eslint.config.mjs",
  ])
    await cp(join(root, path), join(folder, path));
  await mkdir(join(folder, ".husky"));
  for (const path of ["pre-commit", "commit-msg"])
    await cp(join(root, ".husky", path), join(folder, ".husky", path));
  await symlink(join(root, "node_modules"), join(folder, "node_modules"), "dir");
  await writeFile(join(folder, ".gitignore"), "node_modules\n");
  const put = (path, content) => writeFile(join(folder, path), content);
  const read = (path) => readFile(join(folder, path), "utf8");
  return { git, run, put, read };
}

test("commit hook formats staged source and config, including a filename with spaces", async (t) => {
  const { git, run, put } = await sandbox(t);
  run("pnpm", ["run", "prepare"]);
  const files = {
    "entry js.js": [
      "export const value={enabled:true}\n",
      "export const value = { enabled: true };\n",
    ],
    "entry.ts": ["export const number:number=1\n", "export const number: number = 1;\n"],
    "style.css": [".card{color:red}\n", ".card {\n  color: red;\n}\n"],
    "data.json": ['{"name":"Archie"}\n', '{ "name": "Archie" }\n'],
    "config.yaml": ["items: [one,two]\n", "items: [one, two]\n"],
  };
  for (const [path, [raw]] of Object.entries(files)) await put(path, raw);
  git("add", "--", ...Object.keys(files));
  git("commit", "-m", "test: exercise staged formatter");
  for (const [path, [, formatted]] of Object.entries(files))
    assert.equal(git("show", `HEAD:${path}`), formatted, path);
});

test("ESLint blocks after Prettier runs and restores the staged and working bytes", async (t) => {
  const { git, run, put, read } = await sandbox(t);
  run("pnpm", ["run", "prepare"]);
  await put("code.ts", "export const existing = true;\n");
  git("add", "--", "code.ts");
  git("commit", "-m", "test: seed lint scenario");
  const head = git("rev-parse", "HEAD");
  const staged = "export const existing=true\ndebugger\n";
  const working = staged + "\n// private working edit\n";
  await put("code.ts", staged);
  git("add", "--", "code.ts");
  await put("code.ts", working);
  const failure = run("git", ["commit", "-m", "test: must fail lint"], false);
  assert.match(failure, /code\.ts/);
  assert.match(failure, /no-debugger/);
  assert.ok(failure.indexOf("prettier --write") >= 0);
  assert.ok(failure.indexOf("prettier --write") < failure.indexOf("no-debugger"));
  assert.equal(git("rev-parse", "HEAD"), head);
  assert.equal(git("show", ":code.ts"), staged);
  assert.equal(await read("code.ts"), working);
});

test("a partially staged commit keeps unrelated pending changes out of HEAD", async (t) => {
  const { git, run, put, read } = await sandbox(t);
  run("pnpm", ["run", "prepare"]);
  const kept = "\n// 1\n// 2\n// 3\n// 4\n// 5\n// 6\n\nexport const local = false;\n";
  await put("partial.ts", "export const intended = false;\n" + kept);
  await put("notes.txt", "original\n");
  git("add", "--", "partial.ts", "notes.txt");
  git("commit", "-m", "test: seed partial staging");
  await put("partial.ts", "export const intended=true\n" + kept);
  git("add", "--", "partial.ts");
  const workingTail = kept.replace("local = false", "local = true");
  await put("partial.ts", "export const intended=true\n" + workingTail);
  await put("notes.txt", "unrelated working edit\n");
  git("commit", "-m", "test: exercise partial staging");
  const committed = "export const intended = true;\n";
  assert.equal(git("show", "HEAD:partial.ts"), committed + kept);
  assert.equal(await read("partial.ts"), committed + workingTail);
  assert.equal(git("show", "HEAD:notes.txt"), "original\n");
  assert.equal(await read("notes.txt"), "unrelated working edit\n");
  assert.equal(git("diff", "--cached", "--name-only"), "");
});

test("a conflicting hidden edit is retained if formatting cannot reapply it", async (t) => {
  const { git, run, put, read } = await sandbox(t);
  run("pnpm", ["run", "prepare"]);
  await put("same-line.ts", "export const value = 0;\n");
  git("add", "--", "same-line.ts");
  git("commit", "-m", "test: seed same-line change");
  const head = git("rev-parse", "HEAD");
  const staged = "export const value=1\n";
  const unstaged = "export const value=2\n";
  await put("same-line.ts", staged);
  git("add", "--", "same-line.ts");
  await put("same-line.ts", unstaged);
  const output = run("git", ["commit", "-m", "test: preserve overlapping edit"], false);
  assert.match(output, /merge conflict|could not apply|unstaged changes/i);
  assert.equal(git("rev-parse", "HEAD"), head);
  assert.equal(git("show", ":same-line.ts"), staged);
  assert.equal(await read("same-line.ts"), unstaged);
});
