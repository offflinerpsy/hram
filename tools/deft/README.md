# Hram · Deft styles

The HTML is portable. Neither `npm start` nor `npm run dungeon` needs to install
this toolchain. The local server and the protected dashboard serve inline styles;
do not relax their content security policy or add a browser-side compiler.

## Sources

[Deft](https://usedeft.dev/skills/saadeghi/daisyui) indexes the official
[daisyUI skill](https://github.com/saadeghi/daisyui/tree/master/skills/daisyui)
and its [component guides](https://github.com/saadeghi/daisyui/tree/master/skills/daisyui/components).
The UI uses that collection's daisyUI 5 components and its documented
[Tailwind CSS 4 layout utilities](https://usedeft.dev/skills/saadeghi/daisyui-usage).
The build uses the [dim theme](https://usedeft.dev/skills/saadeghi/daisyui-config)
as a base with Hram palette and shape overrides. No runtime imports. Versions and
integrities are in package-lock.json. The MIT notices are embedded in each page.
The game artwork and symbols are local; no icon package is loaded.

## Pixel titles

Use `pixel-title` on large headings (24 px or larger). The alias `HramPixel`
uses [Tiny5](https://github.com/Gissio/font_tiny5) Regular from the locked
`@fontsource/tiny5` package. Body text, long translations and form controls
retain their ordinary reading face. The builder embeds only the Cyrillic
and Latin WOFF2 files (6,804 bytes in total before base64), unchanged, and
the full SIL Open Font License. There is no font request at runtime.

If upgrading the typeface, inspect both files with
`fc-query --format='%{charset}' <file.woff2>`. Keep all of U+0400–045F,
including Ё, ё, О and П, and ASCII U+0020–007E. Verify the display titles in
both languages before updating the byte hashes in `build.test.mjs`.

## Component mapping

- The player combines button, join, range and alert; the audio element and waveform
  are Hram media and data, not another widget library.
- The dashboard combines navigation, cards, stats, dialogs and field controls.
- The Dungeon uses navbar, select, stats, cards, lists, buttons, badges and a modal.
  Its scene is application content, not a daisyUI component.

## Rebuild from the repository root

Use Node.js 22+ and npm with platform-specific optional dependencies enabled.
After assembling the main page or editing the Dungeon HTML, run:

```sh
npm ci --prefix tools/deft --ignore-scripts --no-audit --no-fund
npm --prefix tools/deft run build
npm --prefix tools/deft run check
npm --prefix tools/deft test
```

Append `-- main` or `-- dungeon` to the build/check command for one page.
The compiler reads the finished HTML (including inline JavaScript templates),
not the historical migration fragments. Write class variants as whole strings
in the source; concatenating class name fragments defeats static detection.
The generated slot is `<style id="hram-deft"></style>`. Never edit its contents.
The builder excludes its previous output from scanning, limits each page's CSS
to that page's source, and refuses missing/duplicate slots. Check mode detects
outdated CSS without changing the HTML. No deploy, credentials or cloud APIs
are involved in the build.
