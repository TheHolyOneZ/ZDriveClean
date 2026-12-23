<div align="center">

<img src="public/icon.png" width="112" alt="Four layers of rock, the pink one sliding out" />

# ZDriveClean

See what fills a drive, then move what you don't need to the Trash.<br/>
For Linux, Windows and macOS. Built with Tauri v2 and Rust.

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-5c6468?style=flat-square" alt="License: GPL-3.0" /></a>
  <img src="https://img.shields.io/badge/platform-Linux%20%7C%20Windows%20%7C%20macOS-5c6468?style=flat-square" alt="Platforms: Linux, Windows, macOS" />
  <img src="https://img.shields.io/badge/version-2.0.0-5c6468?style=flat-square" alt="Version 2.0.0" />
</p>

</div>

ZDriveClean reads a drive or folder and draws it like a drill core: every folder is a layer, as thick as the space it takes. You look around, flag what can go, review the list once, and it moves to your Trash. If you'd rather skip the Trash, you can delete for good after a second question.

![A home folder as a 3D relief, colored by file type](docs/screenshots/relief.jpg)

## Looking around

| View | What it shows |
|---|---|
| **Browser** | One folder at a time, with a core beside the list that shows each entry's share. Sort by size, name or age, filter by name or pattern |
| **Treemap** | Every folder and file as an area. **Relief** turns the same map into 3D, where taller blocks have gone longer without a change |
| **Sunburst** | Folders as rings, one level per ring. Click the center to go up |
| **Largest** | The 1,000 largest files in the scan, with filters by file type |
| **Search** | Everything in the scan, described in plain words |
| **Apps** | Installed packages, including libraries, with their size |
| **Developer** | What your projects and tools can rebuild. Off until you turn on developer mode |

The treemap and the sunburst color files by type or by age. Click anything in them to pin a card with its size, age and actions. Double-click a folder to open it, or Ctrl+click to select several.

Very small items are grouped into one block per folder, so the areas still add up to the folder's size.

<table>
<tr>
<td><img src="docs/screenshots/sunburst.jpg" alt="Sunburst of a home folder" /></td>
<td><img src="docs/screenshots/search.jpg" alt="A search for large old videos" /></td>
</tr>
</table>

## Selecting several

`Ctrl+click` adds an item to the selection, `Shift+click` takes everything in between and `Ctrl+A` takes the whole list. `Space` flags all of it, and one Undo takes that back. `Esc` clears the selection. This works in the lists, the treemap, the relief, the sunburst and in developer mode.

![Three files selected in a folder, light theme](docs/screenshots/select.jpg)

## Patterns

Every filter box and the search understand these. Put a space between them to combine them.

| Type | Finds |
|---|---|
| `1.5.9` | Names with this in them |
| `-1.5.9` | Leaves these out. `!` works too |
| `*.rpm` | A wildcard for the whole name, `*` for anything and `?` for one character |
| `/_1\.[0-5]\./` | A regular expression between slashes |
| `-/beta\|rc/` | Leaves out whatever the expression finds |

So `*.rpm -1.5.9` in a releases folder lists every `.rpm` except that version. Upper and lower case don't matter. The search runs on Rust's regex engine, which has no look-ahead and no backreferences.

## Old versions

In a folder with several versions of the same file, the Browser marks the ones that have a newer version next to them. Pick **Old versions**, choose how many of each to keep, and flag the rest with one button.

![Old versions in a releases folder](docs/screenshots/versions.jpg)

Versions are compared as numbers, so 1.10.0 is newer than 1.9.0. A beta or release candidate never pushes out a finished version. Each kind of file counts on its own, so the newest `.deb` and the newest `.exe` both stay. Photos, videos, music and names that only carry a date are left alone.

## Search

Type what you remember:

```
videos over 1 gb older than 2 years
big old zips in downloads
*.log over 10 mb
empty folders
old versions in releases keep 2
```

The words it understood appear as chips under the box, and you can remove any of them. These also work: `in:projects`, `ext:mkv,mp4`, `type:video`, `newer:7d`, `older:1y`, `is:folder`, `-draft`, `"exact words"`, and every [pattern](#patterns) above. If nothing matches a name, it looks for close spellings. You can flag every result at once.

Ages use the date a file was last modified. ZDriveClean can't tell when you last opened it.

## Cleaning

1. **Flag** files and folders in any view. Flagging a folder covers everything in it, so nothing is counted twice.
2. **Review** the list. Items that can't be moved are marked there with the reason.
3. **Move to Trash**, or switch to **Delete for good**. The app then scans again and brings you back to the folder you were in.

Moving files to the Trash doesn't free space until you empty it. On Linux and Windows you can put everything back from the result screen. On macOS, open the Trash and move the items back yourself.

**Delete for good** works like `rm -rf`: the files skip the Trash and nothing can bring them back. The review always opens on the Trash. If you switch, the app shows the largest items once more and waits until you tick that you don't need them. It only deletes what you flagged, and the limits below still apply. A link is removed without touching what it points to, and a folder with another drive or subvolume inside is left alone.

![The review, switched to Delete for good](docs/screenshots/delete.jpg)

Your flags are saved and survive a restart.

**Where things go.** On Windows it's the Recycle Bin, on macOS the Trash. On Linux, files on the drive that holds your home folder go to `~/.local/share/Trash`, and files on another drive go to a `.Trash-<your user id>` folder on that drive. If you can't create that folder there, ZDriveClean says so before you start and leaves the files alone. It doesn't copy them to your home drive. You can still delete them for good.

**What it refuses.** System folders, your home folder itself, folders like `~/.config` that apps depend on, and anything that contains your Trash can't be flagged.

## Suggestions

The panel on the right lists what's usually worth a look. Each group is marked **Safe**, which means it's recreated when needed, or **Check first**. Nothing in a "Check first" group is ticked for you.

- **Browser and app caches.** On Linux, every folder in `~/.cache` plus the caches a few apps keep in `~/.config`. On macOS, `~/Library/Caches` and `~/.cache`. On Windows, the caches of common browsers and chat apps. Some of these are large downloads, like AI models or packages, that take a while to fetch again. Those start unticked.
- **Old temporary files.** Your own files in the system's temp folders, untouched for more than a day.
- **Old installers in Downloads.** `.deb`, `.rpm`, `.flatpakref` and `.AppImage` on Linux, `.dmg` and `.pkg` on macOS, `.exe` and `.msi` on Windows, older than 30 days.
- **Old archives in Downloads.** Zip and tar files older than 30 days. They may be your only backup.
- **Packages and build caches.** Folders like `node_modules` and Cargo's `target`, only next to a matching project file.
- **Build output and environments.** Folders like `build` and `dist` inside a project, and virtual environments.
- **Large files, not modified in a year.** Over 100 MB.
- **Duplicate files.** On request. Files are compared by their full content, and one copy of each stays. Copies inside projects and system folders are left out.

## Developer mode

![Projects with what can be rebuilt](docs/screenshots/developer.jpg)

Turn it on in Settings or from the command palette (`Ctrl+K`). It adds a tab with two lists.

- **Projects.** Every project in the scan with its dependency folders, build output, caches and virtual environments, how long the project has been idle, and how to get each folder back. It covers Node, Rust, Python, Java, .NET, Flutter, Xcode, C and C++, PHP, Elixir, Haskell, Zig, Terraform, Unity and Unreal. A folder counts only if a matching project file sits next to it. App folders, such as editor extensions, are left alone.
- **Shared caches.** Package caches, toolchains, SDKs and downloaded models on this computer, such as the Cargo registry, npm and pip caches, Go modules, Rust toolchains and Hugging Face models.

## Apps

| System | Sources |
|---|---|
| **Linux** | Flatpak, Snap, dpkg, rpm, pacman, Homebrew, and AppImages in `~/Applications`, `~/AppImages`, `~/.local/bin`, `~/Downloads`, `/opt` and `/usr/local/bin` |
| **macOS** | Apps in `/Applications` and `~/Applications`, and Homebrew |
| **Windows** | Desktop programs from the installed apps list. Microsoft Store apps aren't included |

ZDriveClean doesn't uninstall anything. For a package it gives you the uninstall command to copy. Only AppImages and macOS apps can be moved to the Trash from here.

## How sizes are counted

- A scan stays on one drive. Other drives, network folders, `/proc` and `/sys` are skipped. On btrfs, the mounted subvolumes of the same drive are included.
- Symbolic links aren't followed. On Linux and macOS, a file with several hard links is counted once.
- Sparse files count as the space they use. Files that exist only in the cloud, such as OneDrive or iCloud placeholders, count as nothing.
- If the drive compresses or shares data, file sizes can still add up to more than the drive reports as used.

## Keyboard

| Keys | Action |
|---|---|
| `Ctrl+K` | Command palette |
| `Ctrl+F` | Search |
| `Ctrl+1` to `Ctrl+7` | Switch views |
| `Arrows`, `Enter`, `Backspace` | Move, open, go up |
| `Space` | Flag or unflag, or flag the selection |
| `Ctrl+click`, `Shift+click` | Select one more, or everything in between |
| `Ctrl+Space`, `Shift+Up`, `Shift+Down` | The same from the keyboard |
| `Ctrl+A`, `Esc` | Select everything shown, clear the selection |
| `O` | Show in file manager |
| `Ctrl+Enter` | Review flagged items |
| `Ctrl+R` or `F5` | Scan again |
| `Ctrl+,` | Settings |

On macOS, use Command instead of Ctrl. Settings also has a light and a dark theme, reduced motion, and a switch that replaces the 3D scenes with flat drawings.

## Install

Builds are at **[zsync.eu/zdriveclean](https://zsync.eu/zdriveclean/)** and under [Releases](https://github.com/TheHolyOneZ/ZDriveClean/releases).

| System | File |
|---|---|
| Windows 10 and 11, 64-bit | `x64-setup.exe`, or `x64_en-US.msi` |
| macOS 13 or later, Apple silicon and Intel | `universal.dmg` |
| Debian, Ubuntu, Mint | `amd64.deb` |
| Fedora, openSUSE | `x86_64.rpm` |
| Any other Linux | `amd64.AppImage` |

ZDriveClean is developed and tested on Linux. The Windows and macOS versions are new in 2.0.0 and have barely been tested, so please [open an issue](https://github.com/TheHolyOneZ/ZDriveClean/issues) if something is off.

The builds aren't signed. If SmartScreen stops the installer on Windows, choose More info, then Run anyway. If macOS refuses to open the app, run `xattr -dr com.apple.quarantine /Applications/ZDriveClean.app` once.

### Build it yourself

You need [Rust](https://rustup.rs/) 1.82 or newer, [Node.js](https://nodejs.org/) 20.19 or newer, [pnpm](https://pnpm.io/), and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

```bash
git clone https://github.com/TheHolyOneZ/ZDriveClean.git
cd ZDriveClean
pnpm install
pnpm tauri build
```

The packages are in `src-tauri/target/release/bundle/`: `.deb`, `.rpm` and `.AppImage` on Linux, `.msi` and `.exe` on Windows, `.dmg` on macOS.

### Work on it

```bash
pnpm tauri dev
```

`pnpm dev` on its own opens the interface in a browser with made-up data, which is handy for design work. Add `?empty`, `?clean` or `?slow` to the address to see those states.

```bash
cargo test --lib --manifest-path src-tauri/Cargo.toml
```

## Built with

| Part | Library |
|---|---|
| Window and backend | [Tauri v2](https://tauri.app/), Rust |
| Interface | [React 19](https://react.dev/), TypeScript, [Vite](https://vitejs.dev/), [Zustand](https://github.com/pmndrs/zustand) |
| Drawings | [d3-hierarchy](https://github.com/d3/d3-hierarchy) on canvas, [three.js](https://threejs.org/) for the cores and the relief |
| Long lists | [@tanstack/react-virtual](https://tanstack.com/virtual) |
| Reading the drive | A parallel walk on [Rayon](https://crates.io/crates/rayon) threads. The tree stays in Rust and the interface asks for the part it shows |
| Patterns in the search | [regex](https://crates.io/crates/regex) |
| Trash | [trash](https://crates.io/crates/trash) |
| Duplicates | [blake3](https://crates.io/crates/blake3) |
| Type | [Geologica](https://github.com/googlefonts/geologica) and [Sometype Mono](https://github.com/googlefonts/sometype-mono), bundled |
| Icons | [Lucide](https://lucide.dev/) |

## License

GPL-3.0. See [LICENSE](LICENSE).

Made by [TheHolyOneZ](https://github.com/TheHolyOneZ).
