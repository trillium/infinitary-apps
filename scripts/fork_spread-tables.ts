import { posix } from "node:path";
import ts from "typescript";

/**
 * The tables of channels and reads the journey chooser cannot see from
 * upstream's files alone (.capabilities/journey-chooser-spread-tables.md).
 * ./window-messages.ts follows the contract's own spreads one module deep and
 * reads only the entries written in the read catalog itself. The fork keeps
 * its channels and reads in files of its own, which upstream's tables spread
 * in by one line (`...forkSettingsChannels`, `...forkReads`), so without this
 * a change inside one of them chooses no journey.
 */

type Read = (file: string) => string | undefined;
type Table = { file: string; name: string };

/**
 * The tables each of a module's top-level object literals spreads in, with the
 * module that declares each. As in ./window-messages.ts, a table built by a
 * call is not followed, nor is one imported other than by a relative path.
 */
function spreadsIn(file: string, text: string): Map<string, Table[]> {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const declared = new Map<string, Table>();
  const spread = new Map<string, string[]>();
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const specifier = statement.moduleSpecifier.text;
      const bindings = statement.importClause?.namedBindings;
      if (!specifier.startsWith(".") || !bindings || !ts.isNamedImports(bindings)) continue;
      const from = `${posix.join(posix.dirname(file), specifier).replace(/\.ts$/, "")}.ts`;
      for (const { name, propertyName } of bindings.elements)
        declared.set(name.text, { file: from, name: (propertyName ?? name).text });
    }
    if (!ts.isVariableStatement(statement)) continue;
    for (const { name, initializer } of statement.declarationList.declarations) {
      if (!ts.isIdentifier(name)) continue;
      declared.set(name.text, { file, name: name.text });
      let value = initializer;
      while (value && (ts.isAsExpression(value) || ts.isSatisfiesExpression(value)))
        value = value.expression;
      if (!value || !ts.isObjectLiteralExpression(value)) continue;
      spread.set(
        name.text,
        value.properties.flatMap((property) =>
          ts.isSpreadAssignment(property) && ts.isIdentifier(property.expression)
            ? [property.expression.text]
            : [],
        ),
      );
    }
  }
  return new Map(
    [...spread].map(([name, tables]) => [name, tables.flatMap((table) => declared.get(table) ?? [])]),
  );
}

/**
 * Adds to `contract`, the tables whose edits are edits to a message, every
 * table they or the read `catalog` spread in on either side of the change,
 * however deep, and returns the catalog's as `[file, table]`.
 */
export function addSpreadTables(
  contract: Map<string, Set<string>>,
  catalog: Table,
  sides: readonly Read[],
): [file: string, table: string][] {
  const reads = new Map<string, Table>();
  const follow = (roots: readonly Table[], read: Read) => {
    const found = new Map(roots.map((table) => [`${table.file} ${table.name}`, table]));
    const modules = new Map<string, Map<string, Table[]>>();
    // A Map's iteration reaches the entries added during it, so each table found is followed too.
    for (const { file, name } of found.values()) {
      const spreads = modules.get(file) ?? spreadsIn(file, read(file) ?? "");
      modules.set(file, spreads);
      for (const table of spreads.get(name) ?? []) found.set(`${table.file} ${table.name}`, table);
    }
    return found;
  };
  for (const read of sides) {
    const channels = [...contract].flatMap(([file, names]) => [...names].map((name) => ({ file, name })));
    const spread = follow([catalog], read);
    spread.delete(`${catalog.file} ${catalog.name}`);
    for (const [key, table] of spread) reads.set(key, table);
    for (const { file, name } of [...follow(channels, read).values(), ...spread.values()])
      contract.set(file, new Set([...(contract.get(file) ?? []), name]));
  }
  return [...reads.values()].map(({ file, name }) => [file, name]);
}
