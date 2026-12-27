### Fixed
- **`npm test` and the PR check now run on every PR, also one that is stacked on another branch.** Both workflows only listened to PRs into `master` and `release/**`, so ten of the twenty open PRs had no check at all. They run again when a PR gets a new base, so a green result from the old base does not follow it to `master`. The PR check compares a stacked PR with its own base, so it only looks at that PR's changes. Editing a PR's title or text also starts a run: GitHub sends the same event for both.
  - Still read-only and without secrets. The native builds run as before, and the rules for `master` are the same.
  - `scripts/test-ci-every-pr.js` fails if the filter comes back.
