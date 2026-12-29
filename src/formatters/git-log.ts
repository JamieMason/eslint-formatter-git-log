import colors from 'picocolors';
import type { Report } from './blame.js';
import { defaultLocation } from './cache.js';
import { blameAsync, blameSync } from './blame.js';
import { getUserEmail } from './get-user-email.js';
import { relativeDate } from './relative-date.js';

// Only require the fields we use. Older ESLint releases ship without types.
export interface LintResult {
  filePath: string;
  source?: string | undefined;
  output?: string | undefined;
  messages: readonly {
    line?: number | undefined;
    column?: number | undefined;
    message: string;
    ruleId?: string | null;
    severity: number;
  }[];
}

export interface FormatterContext {
  cwd: string;
  color?: boolean | undefined;
}

type Styles = Record<
  | 'error'
  | 'filePath'
  | 'warning'
  | 'location'
  | 'rule'
  | 'commit'
  | 'date'
  | 'email',
  (text: string) => string
>;

function styles(palette: ReturnType<typeof colors.createColors>): Styles {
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
  cache: true,
  cacheLocation: defaultLocation,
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
  /** Reuse attribution for unchanged, committed lines. */
  cache?: boolean;
  /** Cache directory, relative to the ESLint working directory. */
  cacheLocation?: string;
  /** Match the author's complete email address, including case. */
  email?: string | undefined;
  /** When both filters are set, the address must match both. */
  emailRegExp?: RegExp | undefined;
  gutter?: string;
  label?: Partial<typeof defaultConfig.label>;
  locationColumnWidth?: number;
  style?: Partial<Styles>;
}

function render(
  results: readonly LintResult[],
  { byResult, abbrev, blankBoundary }: Report,
  config: Config,
  color?: boolean,
) {
  if (!results.some(({ messages }) => messages.length)) return '';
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
  const now = Math.floor(Date.now() / 1000);
  let output = '';

  for (const result of results) {
    const { filePath, messages } = result;
    const file = byResult.get(result);
    let showPath = true;
    let lastCommit: string | undefined;
    let footer = '';
    for (const { line, column, ruleId, severity, message } of messages) {
      const lineNumber = line || 1;
      const info = file?.lines.get(lineNumber);
      if (!info && !file?.status && file?.lines.has(lineNumber)) {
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
        if (file?.status)
          output += `${footIndent}${style.commit(file.status)}\n`;
        continue;
      }
      const { commit, timestamp, email, boundary } = info;
      if (config.style || commit !== lastCommit) {
        lastCommit = commit;
        const hash =
          boundary && blankBoundary
            ? ''
            : (boundary ? '^' : '') + commit.slice(0, abbrev);
        const date = relativeDate(now - timestamp);
        footer = `${footIndent}${style.commit(hash)} ${style.email(`<${email}>`)} ${style.date(`(${date})`)}\n`;
      }
      output += footer;
    }
  }
  return output;
}

export function createGitLogFormatter(config: Config = {}) {
  function formatter(results: readonly LintResult[]): string;
  function formatter(
    results: readonly LintResult[],
    context: FormatterContext,
  ): Promise<string>;
  function formatter(
    results: readonly LintResult[],
    context?: FormatterContext,
  ) {
    // ESLint supplies a context and awaits formatters. Direct callers expect a string.
    if (context) {
      return blameAsync(results, context.cwd, config).then((files) =>
        render(results, files, config, context.color),
      );
    }
    return render(results, blameSync(results, config), config);
  }

  formatter.defaultConfig = defaultConfig;
  formatter.getUserEmail = getUserEmail;
  formatter.withConfig = createGitLogFormatter;
  return formatter;
}

export type GitLogFormatter = ReturnType<typeof createGitLogFormatter>;
export const gitLogFormatter: GitLogFormatter = createGitLogFormatter();
