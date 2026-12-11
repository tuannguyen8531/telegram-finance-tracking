---
trigger: always_on
description: Commit message conventions and output language standards for telegram-finance-tracking.
---

# Project Conventions

## Git Commit Messages
- All commit messages MUST follow Conventional Commits format: `<type>(<scope>): <description>`.
- Use lowercase `<type>` from: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `build`, `ci`, `perf`, `style`.
- Keep `<scope>` concise and meaningful (e.g., `core`, `db`, `ai`, `telegram`, `scripts`, `docs`, `git`).
- Write `<description>` in concise imperative style (no trailing period).
- Examples:
  - `feat(core): initial telegram finance tracking bot on Cloudflare Workers`
  - `fix(parser): strip trailing punctuation from Vietnamese amounts`
  - `docs(readme): update Cloudflare D1 deployment steps`
  - `chore(license): add MIT license`

## Output Language Standards
- **Terminal / CLI scripts (`scripts/`):** All terminal output, usage help, and error messages MUST be in clear English.
- **Telegram Bot messages (`src/telegram/`, `src/db/`):** All user-facing messages MUST be in neutral Vietnamese (no roleplay pronouns).
