# master-bar

A Claude Code mod that adds one bar above the prompt box, in the terminal and in the Claude Desktop app's Code tab.

- **Rings**: how full the context window is (`ctx`), and how much of the 5-hour (`5h`) and 7-day (`7d`) usage limits you have used. Blue under 60%, amber under 85%, red above. `–` means Claude Code has no reading yet (before the first reply, or when you're not on a subscription).
- **Prompt cache**: an orange ring that empties over the hour, reading `warm Nm cache` while the prompt cache is alive and `cold cache` once it has expired. The countdown comes from Claude Code's own cache expiry (one hour after the last request on a 1-hour cache).
- **Master prompt**: type a rough draft, press the button (or focus the bar with `ctrl+x` then `tab` and press `m` in the terminal). The draft is rewritten into a stronger, more ambitious prompt and put back in the box. It is never sent: read it, edit it, then press Enter yourself.
- **Compact**: compacts the conversation, the same as `/compact` (this one does call the model, only when you press it).

**Floating on Desktop**: in the Desktop app's Code tab the bar floats with no background, sitting on the prompt box's top edge at its right side. There the rings are drawn as ring characters (○ ◔ ◑ ◕ ●), and Master prompt and Compact are clicked as words. The terminal keeps the bar above the prompt.

The bar only reads Claude Code's own numbers and makes no model calls of its own. The model is called only when you press Master prompt (using the session's current model) or Compact.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install master-bar --marketplace iitdaniel/claude-master-bar
```

Answer `y` to add the marketplace, then pick a scope (`user` puts it in every project).

From a shell:

```bash
claude plugin install master-bar --marketplace iitdaniel/claude-master-bar
```

In the Claude Desktop app, where `/plugin` does not run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `iitdaniel/claude-master-bar`, then **Add plugin**.

Start a new session afterwards to see the bar.
