# Mini Play: game files

The larger game files used by the [Mini Play site](https://austin-code.com/).
This repository is a plain static tree: each folder under `Games/` is one game and
opens at its own `index.html`.

## Publish on GitHub Pages

1. Push the contents of this folder to the `main` branch of
   [Code-X86/mini-play-heavy](https://github.com/Code-X86/mini-play-heavy).
2. In Settings -> Pages choose *Deploy from a branch*, branch `main`, folder `/`.
3. The files appear at https://code-x86.github.io/mini-play-heavy/.

Do not add a custom domain here: the site builds links from the configured base
URL and the heavy files are intentionally a separate project site.

Some games were published with features removed (online multiplayer, score
submission, remote downloads) so they work from static hosting. Each game folder
keeps its original licence and credits.
