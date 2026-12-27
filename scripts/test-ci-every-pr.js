// CI has to run on every PR, whatever its base. A `branches` filter under
// `pull_request` looks harmless and gave ten of twenty open PRs, the ones
// stacked on another branch, no check at all. And a public repository runs
// strangers' code in these two, so they hold no secret and write nothing.

const assert = require("assert");
const fs = require("fs");
const path = require("path");

for (const name of ["ci.yml", "pr-hygiene.yml"]) {
  const text = fs
    .readFileSync(path.join(__dirname, "..", ".github", "workflows", name), "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/^\s*#.*\n/gm, "");
  const trigger = text.match(/^ {2}pull_request:\n((?: {4}.*\n)*)/m);

  assert.ok(trigger, `${name} runs on pull_request`);
  assert.ok(!/branches|paths/.test(trigger[1]), `${name} runs whatever the PR's base and files are`);

  for (const type of ["opened", "synchronize", "reopened", "edited"]) {
    assert.ok(new RegExp(`types: \\[.*\\b${type}\\b.*\\]`).test(trigger[1]), `${name} runs when a PR is ${type}`);
  }

  assert.ok(!/pull_request_target/.test(text), `${name} never runs a PR's code with this repository's rights`);
  assert.ok(!/secrets\./.test(text), `${name} uses no secret`);
  assert.ok(!/:\s*write\b/.test(text), `${name} only reads`);
  assert.ok(/cancel-in-progress: true/.test(text), `${name} stops the run a newer one replaces`);
  // A skipped job counts as passed for a required check.
  assert.ok(!/^ {4}if:/m.test(text), `${name} never skips its job`);
}

console.log("CI on every PR: no base filter, a new base runs it again, no secrets, read-only.");
