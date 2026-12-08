// `npm run typecheck`: two TypeScript checks.
//
// 1. The app, with the strict root tsconfig.json. The calculator engine is copied
//    unchanged from calculator/src/engine and was written with
//    noUncheckedIndexedAccess off, so only that one kind of error is skipped inside
//    its files (lib/calculator/engine, lib/calculator/store, tests/calculator).
//    Any other error in those files, and every error elsewhere, still fails.
// 2. The calculator engine and its tests, with the calculator's own settings
//    (lib/calculator/tsconfig.json), so it is checked exactly as it was upstream.
import path from "node:path";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "..");
const calculatorDirs = ["lib/calculator/engine/", "lib/calculator/store/", "tests/calculator/"].map((d) =>
  path.join(root, d).replaceAll("\\", "/"),
);

// The codes noUncheckedIndexedAccess produces: "possibly undefined" (2532, 18048),
// "undefined is not assignable" (2322, 2345, 2769), "cannot be used as an index" (2538).
const INDEX_ACCESS_CODES = new Set([2322, 2345, 2532, 2538, 2769, 18048]);

function check(configPath, skip) {
  const config = ts.getParsedCommandLineOfConfigFile(configPath, { noEmit: true }, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (d) => {
      throw new Error(ts.flattenDiagnosticMessageText(d.messageText, "\n"));
    },
  });
  if (!config) throw new Error(`Could not read ${configPath}`);
  const program = ts.createProgram({ rootNames: config.fileNames, options: config.options, projectReferences: config.projectReferences });
  const all = [...config.errors, ...ts.getPreEmitDiagnostics(program)];
  const kept = all.filter((d) => !skip(d));
  if (kept.length > 0) {
    const host = { getCanonicalFileName: (f) => f, getCurrentDirectory: () => root, getNewLine: () => ts.sys.newLine };
    process.stdout.write(ts.formatDiagnosticsWithColorAndContext(kept, host));
  }
  return { kept: kept.length, skipped: all.length - kept.length };
}

const inCalculator = (d) => {
  const file = d.file?.fileName.replaceAll("\\", "/");
  return Boolean(file && calculatorDirs.some((dir) => file.startsWith(dir)));
};

const app = check(path.join(root, "tsconfig.json"), (d) => inCalculator(d) && INDEX_ACCESS_CODES.has(d.code));
const engine = check(path.join(root, "lib/calculator/tsconfig.json"), () => false);

console.log(
  `App (strict): ${app.kept} error(s)` +
    (app.skipped ? `, ${app.skipped} index-access note(s) skipped inside the unchanged calculator engine` : "") +
    `\nCalculator engine (its own settings): ${engine.kept} error(s)`,
);
process.exit(app.kept + engine.kept > 0 ? 1 : 0);
