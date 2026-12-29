import { execFileSync } from 'node:child_process';
import colors from 'picocolors';

export const getUserEmail = () => {
  try {
    const email = execFileSync('git', ['config', 'user.email'], {
      encoding: 'utf8',
    }).trim();
    const mailmap = execFileSync('git', ['check-mailmap', '--stdin'], {
      input: `<${email}>\n`,
      encoding: 'utf8',
    });
    return (mailmap.match(/<([^>]+)>\s?$/) || [])[1] || '';
  } catch (err) {
    console.error(
      colors.red(
        `
ERROR: No Git Committer Email could be found.

Possible Reasons
1. git config user.email did not return a valid Email.
2. git check-mailmap did not return a valid Email.

https://github.com/JamieMason/eslint-formatter-git-log
`.replace(/^\s+/, ''),
      ),
    );
    throw err;
  }
};
