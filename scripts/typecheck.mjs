// Check the exhaustive SDK compatibility gates without substituting any DSH host types.
// Desktop archives omit their .d.ts files, so full DSH typechecking is unavailable here.
import ts from 'typescript';
const options = {
  noEmit: true, strict: true, skipLibCheck: true,
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  allowImportingTsExtensions: true,
};
const program = ts.createProgram(['src/catalog.ts'], options);
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length) {
  console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCurrentDirectory: () => process.cwd(), getCanonicalFileName: x => x, getNewLine: () => '\n',
  }));
  process.exitCode = 1;
} else console.log('SDK catalog and exhaustive compatibility-gate typecheck passed against pi-ai 1.10.0');
