# Step 00: Readiness Check — Notes

Fork: `AnasAhmed001/learn-mcp`
Started: 1 December 2026

## Tool versions

Checked on 1 December 2026, in the fork's folder.

| Tool | Version | Requirement | OK? |
| --- | --- | --- | --- |
| Node.js | v24.12.0 | 24 or later | ✅ |
| npm | 11.7.0 | ships with Node | ✅ |
| git | 2.52.0.windows.1 | any recent version | ✅ |
| Wrangler | 4.170.0 | installed via npx | ✅ |

## Readiness checks

| # | Check | Passed? | What I read |
| --- | --- | --- | --- |
| 1 | Git and GitHub | Yes | Forked and cloned with GitHub Desktop; commit, tag and push made by hand after reading the diff |
| 2 | The terminal | Yes | Versions and `STOCKROOM_ENV` checked in PowerShell: `dev` in the shell that set it, empty in a new one |
| 3 | Reading TypeScript | Yes | Read the `checkStock` function and answered its three questions |
| 4 | HTTP, JSON and APIs | Yes | Read a `200 OK` response: status line, `Content-Type` and the JSON body |
| 5 | SQL basics | Yes | Read a `SELECT` with `JOIN`, `WHERE` and `GROUP BY` over `customers` and `orders` |
| 6 | Keeping secrets safe | Yes | `.dev.vars` locally, `wrangler secret put` in production, and rotate a key that leaks |
| 7 | Working with Claude in a Claude project | Adapted | Taken in OpenCode instead of a Claude project; see the workflow note below |

All seven checks were self-assessed against the tests in this step's `README.md`,
without working through the reading for any of them.

## Notes on the workflow

- Check 7 was taken in OpenCode rather than in a Claude project. The skills
  (`build-mcp-server`, `build-mcp-app`, `build-mcpb`) are registered in that
  session and are used directly, and the same "never commit or push" rule
  applies: every commit and tag is made by hand in GitHub Desktop.
- Secrets: `.dev.vars` and `.dev.vars.*` are ignored by git; `.dev.vars.example`
  is committed with placeholders only.
