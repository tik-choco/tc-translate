# tc-translate on mistseed 0.4.3

Evidence that the move to the shared node of `@tik-choco/mistseed` builds, passes its tests and works with
the version before it (`a8ae2a5`). The result of the last run is in [results/](results/).

## Run it again

```sh
npm ci
npx playwright-core install --only-shell chromium   # once
node interop/mistseed/run.mjs                       # about a minute; exit code 0 when everything passes
```

`--new <commit>` checks a commit instead of the files of this checkout. `--out <directory>` writes somewhere
else than `results/`. The npm registry is needed. Nothing is staged, committed or published.

## What it does

[run.mjs](run.mjs) exports both versions to a temporary directory, then runs `npm ci` and `npm run build` in each.
In the new one it also runs `npm ls`, `npm run check:mist` (one copy of each mist package, at the pinned version)
and `npm run test`.

[browser.mjs](browser.mjs) serves both builds from one origin. Each player is a Chromium process of its own.

| Scenario | Passes when |
| --- | --- |
| consumer old/new × provider old/new (4) | The consumer gets a translation through the AI room. Each side in turn leaves and enters again, then reloads and returns by itself; every time a new translation arrives |
| AI room and MCP room together, provider old/new (2) | The app is paired with an MCP gateway while it uses the AI room. An MCP tool call and the user's translation run at the same time and each gets its own answer. Leaving the AI room keeps the MCP session, unpairing keeps the AI room, both can be entered again, and both return after a reload. A listener in both rooms sees no message in the wrong one |
| update from old to new on the same origin | The new build shows the history of the old one, whose text is only in CIDs, and leaves the saved settings, history and pairing as they were. It reconnects to the gateway without pairing again and gets answers. The old history is still shown with every other browser closed |
| two tabs of one browser, new | Each tab has a node ID of its own and gets its own answers |

A translation counts only if the provider's browser asked the AI service for it, once. As a control, a browser with
the same history records but without the stored blocks must not show the text. The check was also seen to fail on a
broken copy of the new build (not recorded here): with another invite code, old and new versions did not connect.

## Results

`results/results.json` has the overall `ok`, every command with its exit code, every browser step, the SHA-256 of
each built file and of these scripts, and tool versions. `versions.new.objects` lists the git object IDs of the
checked files: a commit has the same files if, for example, `git rev-parse <commit>:src` prints the ID given for `src`.
`results/output/` has the full output. The temporary and home directories are replaced by `<work>` and `~`.

## What changed for users

The node ID moved from `localStorage` to `sessionStorage`, under the same key. The first start after the update gets a
new ID, a reload keeps it, and every tab is its own peer. Pairings with a gateway do not depend on it.

## What it does not show

The relays are stand-ins in the test process, the AI service is a fake one, and the gateway is written from
mistlib-mcp's specification. Public relays, NAT traversal, real AI services, the real mistl gateway, voice through a
room and browsers other than Chromium are not covered.
