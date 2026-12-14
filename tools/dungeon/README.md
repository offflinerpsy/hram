# Dungeon room in Hram

`dungeon/index.html` is the standalone source. The city’s seventh gate opens the
same **demo** at `/#dungeon`. The host supplies the return link, routing and the one
inline Deft stylesheet. The adapter projects the link into a named slot and
mounts the demo inside an open shadow root only when the room is visited.

## Rebuild after changes to the standalone source

From the repository root, with Node 22+ and the locked [Deft toolchain](../deft/README.md):

```sh
npm ci --prefix tools/deft --ignore-scripts --no-audit --no-fund
node tools/dungeon/embed.mjs --update
npm --prefix tools/deft run build
node tools/dungeon/embed.mjs --check
node --test tools/dungeon/embed.test.mjs
npm --prefix tools/deft run check
```

The update replaces only two marked fragments in
`electronic-church/public/index.html`. Run it **before** compiling Deft so the
city bundle includes the controls used by the room. Do not hand-edit the
embedded copies. If a source marker changes, review the adapter rather than
blindly pasting an entire page into the city.

## Verify on this branch

Start `npm start` with the default offline example data in a clean checkout.
Open the seventh gate. Switch the local language, assign a challenge, then
go Back while the dialog is open. The city regains focus. Re-enter to confirm
the same demo state, and reload to reset. Compare with `npm run dungeon`
on port 8080. These are local branch checks, not a test or release of any
private installation.

Only the room language changes. Its clock stops when the room or tab is hidden.
The local demo keeps no persistent state, handles no payments and changes
no real workers or rules. The adapter adds no endpoints or permissions.
Shadow DOM isolates styling and selectors, **not untrusted code**; review
any new standalone scripts before embedding them.
