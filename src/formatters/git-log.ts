import type { ESLint } from 'eslint';
import colors from 'picocolors';
import type { Blame } from './blame.js';
import { blameAsync, blameSync } from './blame.js';
import { getUserEmail } from './get-user-email.js';

function styles(palette: ReturnType<typeof colors.createColors>) {
  return {
    error: palette.red,
    filePath: palette.underline,
    warning: palette.yellow,
    location: palette.dim,
    rule: palette.dim,
    commit: palette.magenta,
    date: palette.greenBright,
    email: palette.blueBright,
  };
}

export const defaultConfig = Object.freeze({
  email: undefined,
  emailRegExp: undefined,
  gutter: '  ',
  label: { error: 'error', warning: 'warning' },
  locationColumnWidth: 8,
  style: styles(
    process.env.FORCE_COLOR === '0' ? colors.createColors(false) : colors,
  ),
});

export interface Config {
  /** Match the author's complete email address, including case. */
  email?: string;
  /** When both filters are set, the address must match both. */
  emailRegExp?: RegExp;
  gutter?: string;
  label?: Partial<typeof defaultConfig.label>;
  locationColumnWidth?: number;
  style?: Partial<
    Record<keyof typeof defaultConfig.style, (text: string) => string>
  >;
}

function render(
  results: ESLint.LintResult[],
  files: Blame,
  config: Config,
  color?: boolean,
) {
  if (!files.size) return '';
  const {
    gutter = defaultConfig.gutter,
    locationColumnWidth = defaultConfig.locationColumnWidth,
  } = config;
  const filter = config.emailRegExp && new RegExp(config.emailRegExp);
  const defaults =
    color === undefined
      ? defaultConfig.style
      : styles(colors.createColors(color));
  const style = { ...defaults, ...config.style };
  const warning = style.warning(
    config.label?.warning ?? defaultConfig.label.warning,
  );
  const error = style.error(config.label?.error ?? defaultConfig.label.error);
  const footIndent = ' '.repeat(locationColumnWidth + gutter.length);
  let output = '';

  for (const { filePath, messages } of results) {
    const lines = files.get(filePath);
    if (lines === undefined) continue;
    let showPath = true;
    let lastCommit: string | undefined;
    let footer = '';
    for (const { line, column, ruleId, severity, message } of messages) {
      const lineNumber = line || 1;
      const info = lines && lines.get(lineNumber);
      if (info === undefined) {
        throw new Error(`Missing Git blame for ${filePath}:${lineNumber}`);
      }
      if (config.email !== undefined && info?.email !== config.email) continue;
      if (filter) {
        filter.lastIndex = 0;
        if (!info || !filter.test(info.email)) continue;
      }

      if (showPath) {
        output += `\n${style.filePath(filePath)}\n`;
        showPath = false;
      }
      const location = `${lineNumber}:${column || 1}`;
      const indent = ' '.repeat(
        Math.max(0, locationColumnWidth - location.length),
      );
      const status = severity === 1 ? warning : error;
      const rule = ruleId ? style.rule(ruleId) : '';
      output += `${indent}${style.location(location)}${gutter}${status}${gutter}${message}${gutter}${rule}\n`;
      if (!info) {
        output += `${footIndent}${style.commit('untracked')}\n`;
        continue;
      }
      const { commit, date, email } = info;
      if (config.style || !commit || commit !== lastCommit) {
        lastCommit = commit;
        footer = `${footIndent}${style.commit(commit)} ${style.email(`<${email}>`)} ${style.date(`(${date})`)}\n`;
      }
      output += footer;
    }
  }
  return output;
}

export function createGitLogFormatter(config: Config = {}) {
  function formatter(results: ESLint.LintResult[]): string;
  function formatter(
    results: ESLint.LintResult[],
    context: ESLint.LintResultData,
  ): Promise<string>;
  function formatter(
    results: ESLint.LintResult[],
    context?: ESLint.LintResultData,
  ) {
    // ESLint supplies a context and awaits formatters. Direct callers expect a string.
    if (context) {
      return blameAsync(results, context.cwd).then((files) =>
        render(results, files, config, context.color),
      );
    }
    return render(results, blameSync(results), config);
  }

  formatter.defaultConfig = defaultConfig;
  formatter.getUserEmail = getUserEmail;
  formatter.withConfig = createGitLogFormatter;
  return formatter;
}

export const gitLogFormatter = createGitLogFormatter();
