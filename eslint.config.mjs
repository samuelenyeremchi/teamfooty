import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Treat underscore-prefixed names as intentionally unused. The
    // codebase uses `_err`, `_playerName`, `_hint` etc. in callbacks
    // where the param is required by the signature but the value
    // doesn't matter (logger middleware, error swallows, deliberately
    // ignored route params). Without this rule those names still get
    // flagged by no-unused-vars even though the underscore prefix is
    // the conventional opt-out.
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          destructuredArrayIgnorePattern: "^_",
          ignoreRestSiblings: true,
        },
      ],
    },
  },
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Stress-test scripts use k6 conventions (anonymous default
    // export); they don't run as part of the app build.
    "stress/**",
    // Hardhat build output. The .d.ts files hardhat-viem emits per
    // contract use `{}` as a constraint default, which trips
    // no-empty-object-type — 62 errors from generated code we don't
    // write, don't commit, and can't change.
    "artifacts/**",
    "cache/**",
    "typechain-types/**",
  ]),
]);

export default eslintConfig;
