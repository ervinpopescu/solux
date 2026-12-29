# Session notes

Incidental issues found while working; defer unless they block progress.

## Findings

- **Dependency audit findings.** `npm ci` reports 8 known vulnerabilities (3
  moderate, 3 high, and 2 critical) in the current lockfile.
- **Sun arc on days without midnight.** In Cairo on 2024-04-26, the day starts
  at 01:00. The arc adds 720 minutes to that instant and samples 13:00
  instead of noon. Check the linear shortcut in `createMinuteToUtcResolver`.
