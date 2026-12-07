# keyfly

A tiny fly walks a six-legged gait across your prompt. Each keypress nudges one leg; press the same key twice and it stumbles, then recovers with a wing buzz. Hold Shift and it lays an egg on your cursor — a single period that hatches into a second fly after thirty seconds. Two flies, one keyboard, mild chaos.

```bash
npx github:pifranky/keyfly
```

<p>
  <img src="docs/keyfly-two-flies.png" alt="keyfly: two flies on a prompt; the second one is mid wing-buzz after stumbling on a repeated key" width="420">
  <img src="docs/keyfly-egg.png" alt="keyfly: one fly walking, with an egg laid at the cursor that hatches in 29 seconds" width="420">
</p>

There is no npm release yet; run it straight from GitHub. It needs Node 18+ and an interactive terminal at least 40 columns wide, has no runtime dependencies, and works on macOS, Linux, and Windows Terminal. The GitHub install builds `dist/` through `prepare`.

```text

   \\ //
  (@@@)o
   /\/'/\
❯ just a normal prompt █
keyfly · fly 1: 4 steps · esc to quit
```

The fly lives in six inline rows at the bottom of your terminal. It does not use an alternate screen. The inverse cell is your text cursor; the real cursor comes back when you leave. Your text is just ground for the fly. Nothing you type runs as a command.

## How to play

| Key | What it does |
| --- | --- |
| **Printable keys** | Insert text at the cursor and nudge a leg. The fly walks across the whole line, even where there is no text. |
| **Space** | Type a space and drive every fly. Two consecutive spaces can topple both. |
| **Shifted keys** | Lay a `.` egg at the cursor instead of typing the key or moving a leg. |
| **Backspace** | Delete the character before the cursor. Deleting an egg squashes it. |
| **← →** | Move the text cursor. |
| **Enter** | Clear the text, squashing any unhatched egg. The flies stay. |
| **Esc** / **Ctrl-C** / **Ctrl-D** | Quit, clear the region, and print walking and stumble totals. |

The text stops at the available width, with a cell reserved for the cursor. Extra characters still drive the fly. Resizing repositions the flies and trims text that no longer fits; an egg trimmed away is squashed. Below 40 columns, walking pauses behind a resize message.

## How the gait works

Each fly has six legs: front **L1/R1**, middle **L2/R2**, and back **L3/R3**. It uses alternating tripods:

- **Tripod A:** L1, R2, L3.
- **Tripod B:** R1, L2, R3.

The pointer visits **L1 → R2 → L3 → R1 → L2 → R3**, one leg per press. A leg lifts for about 80 ms (`'`), then reaches forward (`\`). When all three legs of a tripod have reached, they push the body one column and plant behind (`/`). **Three presses = one step.** The other tripod keeps its poses. Facing left mirrors the order and glyphs; reaching an edge turns the fly around.

## Stumbles

Each fly remembers the last exact key that drove it. Drive it with the same key twice in a row and it topples for 700 ms. Drives aimed at that fly are ignored while it is down, though your text still types. It then spends 500 ms buzzing its wings and resets its gait. The next press of that same key starts fresh; another repeat stumbles again. A push into the other fly also causes a stumble, and the fly that bumped turns around so the pair never jams.

## Eggs and a second fly

A terminal cannot detect Shift alone. An uppercase **A–Z** or any of `` ~!@#$%^&*()_+{}|:"<>? `` counts as a shifted key. It inserts a real `.` into your text, and the status counts down **30 seconds**. You can edit around it: the egg follows its character, not a fixed column. Backspace or Enter can squash it before the timer ends.

When it hatches, the period disappears and a second fly appears above it, facing the opposite way in a different colour. If the first fly occupies that spot, the hatchling takes the nearest free space. There can be **two flies** and **one unhatched egg** at most. Extra shifted presses say `two flies is enough chaos`.

After hatching, the keyboard splits:

| Keys | Fly |
| --- | --- |
| Backtick, **1–5**, **q w e r t**, **a s d f g**, **z x c v b** | Fly 1 |
| Everything else printable (except shifted keys) | Fly 2 |
| **Space** | Both |

Each fly keeps its own last key, leg pointer, and stumble count. The keys still type into the same prompt.

## Options and sound

```bash
npx github:pifranky/keyfly --mute
npx github:pifranky/keyfly --hatch-seconds 3
npx github:pifranky/keyfly --help
npx github:pifranky/keyfly --version
```

`--hatch-seconds N` accepts whole seconds from **1 to 600** (default **30**). `--mute` or `KEYFLY_MUTE=1` turns off all sound, including the fallback bell. Set `NO_COLOR=1` to disable colours and dim styling; the inverse text cursor stays visible.

The buzz is synthesized in code as a short 8-bit mono WAV and cached once at `os.tmpdir()/keyfly-buzz-<hash>.wav`. Playback runs in a detached child with no UI wait: **afplay** on macOS; **paplay**, then **aplay -q** on Linux; **PowerShell / Media.SoundPlayer** on Windows. If playback is unavailable or fails, it falls back to the terminal bell (which your terminal may silence). Errors stay quiet and active players are stopped on exit.

## Development

```bash
git clone https://github.com/pifranky/keyfly.git
cd keyfly
npm install
npm run build
node dist/cli.js
```

Or, after cloning: `npm install && npm run build && node dist/cli.js`.

```bash
npm run typecheck
npm test
node dist/cli.js --mute --hatch-seconds 1
```

The code is in `src/`:

- `fly.ts`: immutable fly state, alternating tripods, recovery, and sprite frames
- `world.ts`: immutable prompt characters, egg identity, routing, hatching, and collisions; clocks injected in milliseconds
- `render.ts`: six lines from world state, width, and colour preference
- `text.ts`: terminal cell widths and clipping
- `sound.ts`: deterministic WAV synthesis and asynchronous playback
- `cli.ts`: arguments, raw input parser, inline redraws, and terminal cleanup
- `test/`: Node's built-in test runner, compiled alongside the source

## License

MIT. See [LICENSE](LICENSE).
