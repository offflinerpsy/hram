# Third-party components

The MIT license covers the original Hram source in this repository. No dependency binaries, model weights, ephemeris files or third-party datasets are bundled.

Optional components retain their own licenses. In particular, review the upstream Swiss Ephemeris and pyswisseph licensing before distributing an application that uses them. The base dashboard and scheduler do not require Swiss Ephemeris.

- pyswisseph: https://github.com/astrorigin/pyswisseph
- Swiss Ephemeris: https://www.astro.com/swisseph/
- FFmpeg: https://ffmpeg.org/legal.html
- python-telegram-bot: https://github.com/python-telegram-bot/python-telegram-bot
- openpyxl: https://foss.heptapod.net/openpyxl/openpyxl

Local model use and cloud services are optional and remain subject to their providers' terms. Runtime authentication, profiles, private recordings and service exports are deliberately excluded.

## Styles embedded in the HTML entry points

- [daisyUI 5.8.3](https://github.com/saadeghi/daisyui), MIT, copyright (c) 2020 Pouya Saadeghi.
- [Tailwind CSS 4.3.5](https://github.com/tailwindlabs/tailwindcss), MIT, copyright (c) Tailwind Labs, Inc.

The generated style block in each standalone page includes both full MIT notices.
See [Deft sources and offline build instructions](tools/deft/README.md).

## Inline symbols from daisyUI component examples

The dashboard reuses SVG paths from the daisyUI documentation examples for
[Swap](https://daisyui.com/components/swap/),
[Button](https://daisyui.com/components/button/),
[Menu](https://daisyui.com/components/menu/) and related controls.
No icon package is loaded. The original icon terms remain in effect:

- Sun and moon: [Unicons by IconScout](https://github.com/Iconscout/unicons), [IconScout Simple License](tools/deft/notices/unicons.txt).
- Close: [Ionicons](https://github.com/ionic-team/ionicons), [MIT](tools/deft/notices/ionicons.txt), copyright (c) 2015-present Ionic.
- [Heroicons](https://github.com/tailwindlabs/heroicons), MIT, copyright (c) Tailwind Labs, Inc. (same notice as Tailwind CSS).
