import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Section 9 of the brief: no `any`, anywhere.
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "coverage/**", "playwright-report/**", "test-results/**",
    // The calculator's original source, kept only for porting in Phase 8. It has its own tooling.
    "calculator/**", "uae-ct-calculator-FIXED (6)/**",
    // The approved proposal's own build script (the design's source of truth), kept unchanged
    // for comparison; the app's version is lib/proposals/document/build-pptx.ts.
    "proposal-template/reference/**"]),
]);

export default eslintConfig;
