# claude-plugins

My Claude Code plugins.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install turn-meter --marketplace gurbaaz27/claude-plugins
/plugin install opencode-gpt-imagegen --marketplace gurbaaz27/claude-plugins
/plugin install prune-tests --marketplace gurbaaz27/claude-plugins
```

Answer `y` to add the marketplace, then pick a scope (user scope loads it in every session).

## Plugins

### turn-meter

Shows token speed and an estimate of the time left at the right of the prompt footer, e.g. `42 tps · ~2m 10s left`. The values stay after a turn ends, until the next one starts.

- **tps** is estimated live from the streamed characters, then replaced by the API's own output token count over the streaming time when each response finishes. Only the main conversation is measured, not subagents.
- **time left** is a guess from your own history: the median time remaining among your past turns (the last 200 are kept) that ran at least as long as the current one. It reads `eta ?` until three such turns exist.

### opencode-gpt-imagegen

A skill that draws and edits images with OpenAI's GPT Image 2.6 (Flare and Sunburst) through an [OpenCode](https://opencode.ai) Go subscription, so no OpenAI API key or paid ChatGPT plan is needed. Claude reaches for it on its own whenever a task needs an image file that does not exist yet.

It ships the generation script, a set-normaliser that makes independently generated icons actually match, and references on prompting and on compositing text onto generated artwork.

Needs: [bun](https://bun.sh) to run the generation script, [uv](https://docs.astral.sh/uv/) for the normaliser, and ImageMagick for the deterministic pixel work the skill prefers over a generative edit.

Auth: set `OPENCODE_GO_API_KEY`, or sign in with `/connect` inside opencode so the skill can read `~/.local/share/opencode/auth.json`. Put the export in `~/.zshenv` rather than `~/.zshrc` — non-interactive shells never read `~/.zshrc`, and the key would be invisible to the script.

### prune-tests

A skill that deletes low-value tests instead of rewriting them: snapshots, "renders without crashing", copy and class name checks, "was it called" assertions, over-mocked tests, tests of trivial code and duplicates of the same path. Every test left has to name the specific bug it would catch, and you get the before/after test count and runtime.

## Developing

```
claude --plugin-dir plugins/turn-meter      # run a plugin from this checkout
claude plugin validate plugins/turn-meter
claude plugin test plugins/turn-meter
claude plugin eval plugins/opencode-gpt-imagegen
```
