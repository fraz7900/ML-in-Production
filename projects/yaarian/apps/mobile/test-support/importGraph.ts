import { existsSync, readFileSync } from "node:fs";

import ts from "typescript";

export interface SourceHost {
  fileExists(path: string): boolean;
  readFile(path: string): string | undefined;
}

export const diskHost: SourceHost = { fileExists: existsSync, readFile: (path) => readFileSync(path, "utf8") };

const OPTIONS: ts.CompilerOptions = { moduleResolution: ts.ModuleResolutionKind.Bundler, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.Preserve, allowJs: false };

const stringArgument = (call: ts.CallExpression): string | null => {
  const [first] = call.arguments;
  return first !== undefined && ts.isStringLiteralLike(first) ? first.text : null;
};

/** Every module specifier in `source`: import, export-from, import-equals, import("x"), require("x"), import("x") types. */
export function moduleSpecifiers(fileName: string, source: string): string[] {
  const specifiers: string[] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined && ts.isStringLiteralLike(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteralLike(node.moduleReference.expression)) {
      specifiers.push(node.moduleReference.expression.text);
    } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
      const specifier = stringArgument(node);
      if (specifier !== null) specifiers.push(specifier);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      specifiers.push(node.argument.literal.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  return specifiers;
}

/** Every app source file reachable from `entry`: relative specifiers, resolved by the TypeScript module resolver. */
export function reachableFiles(entry: string, host: SourceHost): Set<string> {
  const resolution: ts.ModuleResolutionHost = { fileExists: host.fileExists, readFile: host.readFile };
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const specifier of moduleSpecifiers(file, host.readFile(file) ?? "")) {
      if (!specifier.startsWith(".")) continue;
      const { resolvedModule } = ts.resolveModuleName(specifier, file, OPTIONS, resolution);
      if (resolvedModule !== undefined && !resolvedModule.isExternalLibraryImport) queue.push(resolvedModule.resolvedFileName);
    }
  }
  return seen;
}
