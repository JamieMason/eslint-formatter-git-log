# Dependencies

The formatter uses [picocolors](https://www.npmjs.com/package/picocolors) for
terminal colours. It calls the Git executable on your path and uses the ESLint
version installed in your project.

## Development

- [TypeScript](https://www.npmjs.com/package/typescript) compiles the formatter.
  We use the latest version supported by
  [typescript-eslint](https://www.npmjs.com/package/typescript-eslint).
- [ESLint](https://www.npmjs.com/package/eslint) provides the linter and its
  TypeScript definitions. [@eslint/js](https://www.npmjs.com/package/@eslint/js)
  provides the recommended JavaScript rules. The typescript-eslint package
  includes the TypeScript parser and plugin.
- [@types/node](https://www.npmjs.com/package/@types/node) provides Node.js
  type definitions.
- [Prettier](https://www.npmjs.com/package/prettier) formats the source.
