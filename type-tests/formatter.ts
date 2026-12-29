import type { ESLint } from 'eslint';
import format, {
  type Config,
  type FormatterContext,
  type GitLogFormatter,
  type LintResult,
} from 'eslint-formatter-git-log';

const config: Config = {
  email: format.getUserEmail(),
  emailRegExp: /@example\.org$/,
  style: { commit: (hash) => hash.toUpperCase() },
  label: { error: 'Error' },
};
const custom: GitLogFormatter = format.withConfig(config);
const context: FormatterContext = { cwd: '.' };
declare const results: ESLint.LintResult[];
const input: readonly LintResult[] = results;
export const sync: string = custom(input);
export const asyncReport: Promise<string> = custom(input, context);
export const eslintFormatter: ESLint.FormatterFunction = custom;
format.withConfig(format.defaultConfig);

// @ts-expect-error The exact filter accepts a literal string.
format.withConfig({ email: /example/ });
// @ts-expect-error Style callbacks return the text to display.
format.withConfig({ style: { email: () => 42 } });
// @ts-expect-error An ESLint context makes the call asynchronous.
export const invalid: string = custom(input, context);
