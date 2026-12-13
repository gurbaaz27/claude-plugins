---
name: prune-tests
description: Delete low-value tests (snapshots, "renders without crashing", copy and class name checks, "was it called" assertions, over-mocked tests, trivial code, duplicates), name the bug each surviving test would catch, and report before/after test count and runtime. Use when the user asks to prune, trim, clean up or delete useless tests, or says the test suite is bloated or slow with junk. Not for writing, fixing or de-flaking tests.
---

# Prune tests

Delete low-value tests. Don't rewrite them, delete them.

Scope is what the user named (a path, package or diff), otherwise the whole suite.

## 1. Measure the baseline

Before touching anything, run the suite with the project's own test command and record the test count and the runtime the runner reports. Note any tests already failing or skipped.

If the suite can't run, say why and ask before deleting: without a baseline there is no before/after, and no proof the deletions broke nothing.

## 2. Delete the targets

| Target | What it looks like |
| --- | --- |
| Snapshots | `toMatchSnapshot`, inline snapshots, golden dumps of rendered markup or serialized objects |
| "Renders without crashing" | Mounts or calls something and asserts only that it exists or didn't throw |
| Copy and class name checks | Asserts on UI wording, `className`, CSS or DOM structure |
| "Was it called" | The only assertion is `toHaveBeenCalled`, `assert_called` or similar on a mock |
| Over-mocked | So much is mocked that the assertions check the mocks, not the code |
| Trivial code | Getters, constants, pass-throughs, type shapes, framework or library behaviour |
| Duplicates | Several tests through the same code path. Keep the strongest one |

Judge each test case on what it asserts, not on its name or file. A matching pattern is not a verdict by itself: if the call *is* the behaviour (a payment charged exactly once, no email sent to an opted-out user) or the string *is* the contract (an API error code, a wire format), the test can name its bug and stays.

## 3. Justify every survivor

For each remaining test, name the specific bug it would catch: what someone could change in the source that would ship a defect and turn this test red. "Catches regressions" or "checks that `parse` works" names no bug. "Off-by-one drops the last page when the total is an exact multiple of the page size" does.

If you can't name one, delete the test. A parameterized test counts once, but drop rows that add no distinct bug.

## 4. Clean up after the deletions

Remove what the deleted tests leave behind: empty files and `describe` blocks, snapshot files, unused fixtures, mocks, helpers, imports and test-only dependencies.

Change no source code, and no surviving test. Don't add replacement tests. If a deletion leaves important behaviour uncovered, list it in the report and leave it to the user.

## 5. Verify and report

Run the suite again with the same command. Every survivor that passed before must still pass. Failures that existed before are reported, not fixed or deleted to get a green run.

Report:

- **Before/after**: test count and runtime, with the command used. Report the measured numbers even if runtime barely moved.
- **Deleted**: counts per target category.
- **Survivors**: each test with the bug it catches, grouped by file.
- **Gaps**: behaviour that now has no test, if any.

If a coverage threshold in CI now fails, say so and leave the threshold alone.
