# Self-hosted fonts

Put **Px437_IBM_VGA_8x16.woff** here. It comes from the Ultimate Oldschool
PC Font Pack by VileR (https://int10h.org/oldschool-pc-fonts/), under
CC BY-SA 4.0. Use the file from the `woff - Px (pixel outline)` folder of
the download.

The shell looks for `fonts/Px437_IBM_VGA_8x16.woff` first. If the file is not
there it uses VT323 (bundled from npm), then the system monospace font. The grid
stays aligned whichever font loads, because the renderer measures the font
and corrects its spacing.

Arabic and Sorani text uses Noto Kufi Arabic Bold (700), bundled from npm.
