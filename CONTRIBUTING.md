# Contributing

Thanks for taking a look at Implementation Loop. Issues and pull requests are welcome.

## Ground rules

- **No runtime dependencies.** The runner and state store use Node built-ins only (`node:sqlite` needs Node 22.5+).
- **Contracts are the source of truth.** A stage's shape lives in `contracts/NN-*.json` (`schema`, `checks`, `example`). When you change a contract, update the runner/guardrail logic that reads it and the tests in `runner/tests/runner.test.mjs` in the same change.
- **Skills stay portable.** `skills/*/SKILL.md` files must not name models, profiles or harnesses; only the four role labels (builder, watcher, evaluator, verifier) belong in contracts, docs and prompts.
- **No silent weakening of checks.** A valid guardrail or verdict assertion is fixed in the source, not deleted to turn a suite green.

## Development

```bash
npm test                                      # runner test suite (Node 22.5+ / 24)
node runner/runner.mjs demo-1 --harness fake  # one complete fake run, no model calls
```

Keep pull requests focused on one concern. If you add a contract check or stage behaviour, add a test that fails without your change and note the test counts in the PR description.
