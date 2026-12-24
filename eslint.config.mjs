import tsParser from "@typescript-eslint/parser";
import reactHooks from "eslint-plugin-react-hooks";

export default [
  {
    ignores: [
      "**/node_modules/",
      "**/{.cache,.next,.scratch,.tools,.turbo,.venv}/",
      ".husky/_/",
      "**/{build,coverage,dist,out,release,target,vendor,vendored}/",
      "**/*.{app,dSYM}/",
      "**/*.d.{ts,cts,mts}",
      "**/fixtures/",
      "docs/",
      "features/",
      "prototypes/rust/web/pkg/",
    ],
  },
  {
    files: ["**/*.{js,cjs,mjs,jsx,ts,cts,mts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      "no-debugger": "error",
      "no-dupe-keys": "error",
      "no-unreachable": "error",
      "react-hooks/rules-of-hooks": "error",
    },
  },
  {
    files: ["**/*.jsx"],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
  },
  {
    files: ["**/*.{ts,tsx,cts,mts}"],
    languageOptions: { parser: tsParser },
  },
];
