# Contributing to DrawReel

Thank you for helping. Bug reports, ideas and pull requests are all welcome. English or Bangla is fine.

## Report a problem

Open an issue and say what you did, what you expected and what happened. Add your Windows version, and a small project that shows the problem if you can share one.

## Send a change

1. Fork the repository and make a branch.
2. Build with `.\build.ps1` and try your change in the app. Files in `ui/` are embedded, so build again after editing them.
3. Keep the change small and about one thing.
4. Open a pull request and say how you tested it.

## House rules

- Plain JavaScript in `ui/`; no web framework or build step.
- The app must stay fast on weak PCs.
- Interface text is written in Bangla inside `tr('…')`. Add its English line to `ui/i18n.js`.
- Do not commit videos, voices or fonts you do not have the right to share.

## Wanted most

A sandbox for project code, an installer and code signing.

By contributing you agree that your work is released under the [MIT license](LICENSE).
