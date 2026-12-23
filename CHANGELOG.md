# Changelog

## 2.0.0

A new look, a Windows version next to Linux, a search that takes plain words, patterns to filter and leave things out, and selecting many items at once.

- Select several items at once. Ctrl+click adds one, Shift+click takes everything in between, Ctrl+A takes the whole list and Esc clears it. Space or Flag then flags them all in one go, with an Undo. It works in every view, in the treemap, the sunburst and the 3D relief too.
- Every filter box and the search take patterns. `*.rpm` is a wildcard, `/_1\.[0-5]\./` a regular expression, and a minus in front leaves something out, like `-1.5.9`. The button in the box lists them.
- Delete for good. The review can now skip the Trash, like `rm -rf`. It always opens on the Trash, and deleting asks a second time. This also works for files on a drive that has no Trash.
- Old versions: in a folder full of releases the Browser shows which files have a newer version next to them. Choose how many of each to keep and flag the rest. 1.10.0 counts as newer than 1.9.0, and a beta never pushes out a finished version. The search knows it as well: `old versions in releases keep 2`.
- Search is new. Type `videos over 1 gb older than 2 years` or `big old zips in downloads`. The words it understood show up as chips you can remove, and it finds close spellings.
- Developer mode is new and off by default. It lists every project with its dependency folders and build output, how long it has been idle and how to get each folder back, and the shared caches of your tools.
- A Windows version, with the caches, installers and installed programs of that system. It's new and has barely been tested, so please report what's off. The code also builds on macOS, but there's no download for it in this release.
- A new logo.
- The window is redrawn from scratch: a drill core of your drive, layers colored by file type or age, a treemap you can turn into 3D, a light and a dark theme, and a command palette on Ctrl+K.
- Sizes match what the drive uses. Files with several hard links count once, sparse files count as the space they take, and a scan stays on one drive.
- System folders, your home folder and folders that apps depend on can't be flagged. If something can't go to the Trash, the review says why before you start.
- The AppImage opens on Arch, Fedora and other systems with recent graphics drivers. The window of 1.0.0 stayed empty there.
- On Linux and Windows you can put everything back from the result screen.
- Suggestions marked Check first are never ticked for you, and duplicates always leave one copy.

## 1.0.0

The first version, for Linux only. Browser, treemap, sunburst, largest files and installed apps, cleanup suggestions, duplicate search and a list you review before anything moves to the Trash.
