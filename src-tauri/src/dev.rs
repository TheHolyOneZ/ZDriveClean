use crate::platform;
use crate::scanner::{current, Scan};
use crate::tree::{join, Arena};
use crate::walk::measure;
use serde::Serialize;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};

#[derive(Debug, Serialize, Clone)]
pub struct Artifact {
    pub path: String,
    pub name: String,
    pub what: &'static str,
    pub tool: &'static str,
    pub size: u64,
    pub back: &'static str,
    pub safety: &'static str,
}

#[derive(Debug, Serialize, Clone)]
pub struct Project {
    pub path: String,
    pub name: String,
    pub tools: Vec<&'static str>,
    pub touched: Option<u64>,
    pub size: u64,
    pub artifacts: Vec<Artifact>,
}

#[derive(Debug, Serialize, Clone)]
pub struct Store {
    pub path: String,
    pub name: String,
    pub what: &'static str,
    pub tool: &'static str,
    pub size: u64,
    pub back: String,
    pub safety: &'static str,
}

#[derive(Debug, Serialize, Default)]
pub struct DevReport {
    pub projects: Vec<Project>,
    pub stores: Vec<Store>,
}

struct Rule {
    name: &'static str,
    markers: &'static [&'static str],
    tool: &'static str,
    what: &'static str,
    back: &'static str,
    safe: bool,
}

const JS: &[&str] = &["package.json", "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lock", "bun.lockb", "deno.json"];
const PY: &[&str] = &["pyproject.toml", "setup.py", "setup.cfg", "requirements.txt", "Pipfile", "tox.ini"];
const GRADLE: &[&str] = &["build.gradle", "build.gradle.kts", "settings.gradle", "settings.gradle.kts", "gradlew"];
const NET: &[&str] = &["*.csproj", "*.fsproj", "*.vbproj", "*.sln"];
const TF: &[&str] = &["*.tf"];
const ANY: &[&str] = &[];

const fn rule(
    name: &'static str,
    markers: &'static [&'static str],
    tool: &'static str,
    what: &'static str,
    back: &'static str,
    safe: bool,
) -> Rule {
    Rule { name, markers, tool, what, back, safe }
}

const RULES: &[Rule] = &[
    rule("node_modules", JS, "Node", "Installed packages", "Run your package manager's install", true),
    rule(".next", JS, "Node", "Next.js build", "Rebuilt on the next dev or build", true),
    rule(".nuxt", JS, "Node", "Nuxt build", "Rebuilt on the next dev or build", true),
    rule(".output", JS, "Node", "Nuxt build", "Rebuilt on the next build", true),
    rule(".svelte-kit", JS, "Node", "SvelteKit build", "Rebuilt on the next dev or build", true),
    rule(".astro", JS, "Node", "Astro cache", "Rebuilt on the next dev or build", true),
    rule(".angular", JS, "Node", "Angular cache", "Rebuilt on the next build", true),
    rule(".expo", JS, "Node", "Expo cache", "Rebuilt on the next start", true),
    rule(".turbo", ANY, "Node", "Turborepo cache", "Rebuilt on the next run", true),
    rule(".parcel-cache", ANY, "Node", "Parcel cache", "Rebuilt on the next run", true),
    rule(".webpack", JS, "Node", "Webpack output", "Rebuilt on the next build", true),
    rule("storybook-static", JS, "Node", "Storybook build", "Run the Storybook build", false),
    rule("target", &["Cargo.toml"], "Rust", "Cargo build output", "Run cargo build", true),
    rule("target", &["pom.xml", "build.sbt"], "Java", "Maven or sbt output", "Run the build again", true),
    rule(".gradle", GRADLE, "Java", "Gradle project cache", "Rebuilt on the next build", true),
    rule("build", GRADLE, "Java", "Gradle build output", "Run the Gradle build", false),
    rule("build", &["CMakeLists.txt", "meson.build"], "C and C++", "Build folder", "Configure and build again", false),
    rule("build", &["pubspec.yaml"], "Flutter", "Flutter build output", "Run flutter build", false),
    rule("build", JS, "Node", "Build output", "Run the build script", false),
    rule("build", PY, "Python", "Package build output", "Build the package again", false),
    rule("build", &["Cargo.toml", "Makefile"], "Build", "Build folder", "Run the build again", false),
    rule("dist", JS, "Node", "Build output", "Run the build script", false),
    rule("dist", PY, "Python", "Package build output", "Build the package again", false),
    rule("cmake-build-debug", &["CMakeLists.txt"], "C and C++", "CLion build folder", "Build again", true),
    rule("cmake-build-release", &["CMakeLists.txt"], "C and C++", "CLion build folder", "Build again", true),
    rule(".dart_tool", &["pubspec.yaml"], "Flutter", "Dart cache", "Run flutter pub get", true),
    rule("Pods", &["Podfile"], "Xcode", "CocoaPods packages", "Run pod install", true),
    rule("bin", NET, ".NET", "Build output", "Run dotnet build", false),
    rule("obj", NET, ".NET", "Intermediate files", "Run dotnet build", true),
    rule("__pycache__", ANY, "Python", "Compiled bytecode", "Rebuilt when the code runs", true),
    rule(".pytest_cache", ANY, "Python", "Test cache", "Rebuilt on the next test run", true),
    rule(".mypy_cache", ANY, "Python", "Type check cache", "Rebuilt on the next check", true),
    rule(".ruff_cache", ANY, "Python", "Lint cache", "Rebuilt on the next run", true),
    rule(".tox", PY, "Python", "Test environments", "Rebuilt on the next tox run", true),
    rule(".nox", ANY, "Python", "Test environments", "Rebuilt on the next nox run", true),
    rule("vendor", &["composer.json"], "PHP", "Composer packages", "Run composer install", true),
    rule("deps", &["mix.exs"], "Elixir", "Mix packages", "Run mix deps.get", true),
    rule("_build", &["mix.exs", "dune-project"], "Elixir", "Build output", "Build again", true),
    rule(".stack-work", &["stack.yaml"], "Haskell", "Stack build output", "Run stack build", true),
    rule("dist-newstyle", ANY, "Haskell", "Cabal build output", "Run cabal build", true),
    rule(".zig-cache", ANY, "Zig", "Zig cache", "Rebuilt on the next build", true),
    rule("zig-cache", &["build.zig"], "Zig", "Zig cache", "Rebuilt on the next build", true),
    rule("zig-out", &["build.zig"], "Zig", "Zig output", "Run zig build", false),
    rule(".terraform", TF, "Terraform", "Providers and modules", "Run terraform init", true),
    rule("Library", &["ProjectSettings"], "Unity", "Import cache", "Unity reimports it, which can take a while", false),
    rule("Intermediate", &["*.uproject"], "Unreal", "Intermediate files", "Unreal rebuilds it on open", false),
    rule("DerivedDataCache", &["*.uproject"], "Unreal", "Derived data", "Unreal rebuilds it on open", false),
];

fn has_marker(names: &HashSet<&str>, marker: &str) -> bool {
    match marker.strip_prefix('*') {
        Some(tail) => names.iter().any(|n| n.ends_with(tail)),
        None => names.contains(marker),
    }
}

fn is_environment(arena: &Arena, dir: u32) -> Option<(&'static str, &'static str)> {
    if arena.child_named(dir, "pyvenv.cfg").is_some() {
        return Some(("Virtual environment", "Create it again and reinstall the requirements"));
    }
    if arena.child_named(dir, "conda-meta").is_some() {
        return Some(("Conda environment", "Create it again from your environment file"));
    }
    None
}

fn is_off_limits(path: &str, name: &str) -> bool {
    if cfg!(windows) {
        return matches!(name, "Windows" | "Program Files" | "Program Files (x86)" | "ProgramData" | "AppData" | "$Recycle.Bin" | "System Volume Information");
    }
    if cfg!(target_os = "macos") {
        return name.ends_with(".app") || matches!(path, "/System" | "/Library" | "/Applications" | "/usr" | "/opt" | "/private") || path == platform::to_str(&platform::home().join("Library"));
    }
    matches!(path, "/usr" | "/opt" | "/var" | "/lib" | "/lib64" | "/etc" | "/boot" | "/snap" | "/run" | "/nix" | "/gnu")
        || path == platform::to_str(&platform::home().join("snap"))
}

struct Finder<'a> {
    arena: &'a Arena,
    found: HashMap<u32, (Vec<Artifact>, u32)>,
}

impl<'a> Finder<'a> {
    fn visit(&mut self, dir: u32, path: &str, repo: Option<u32>) -> u32 {
        let arena = self.arena;
        let names: HashSet<&str> = arena.children(dir).map(|c| &*arena.node(c).name).collect();
        let repo = repo.or_else(|| names.contains(".git").then_some(dir));
        let owner = repo.unwrap_or(dir);
        let bundled = names.contains("electron.asar") || path.ends_with("resources/app") || path.ends_with("resources\\app");
        let mut newest = 0;
        for c in arena.children(dir) {
            let n = arena.node(c);
            if !n.is_dir {
                newest = newest.max(n.modified);
                continue;
            }
            let name: &str = &n.name;
            let full = join(path, name);
            if is_off_limits(&full, name) || name == ".git" {
                continue;
            }
            let hit = RULES
                .iter()
                .find(|r| r.name == name && (r.markers.is_empty() || r.markers.iter().any(|m| has_marker(&names, m))))
                .map(|r| (r.what, r.tool, r.back, r.safe))
                .or_else(|| is_environment(arena, c).map(|(what, back)| (what, "Python", back, false)));
            if let Some((what, tool, back, safe)) = hit {
                if n.size > 0 && !bundled {
                    let label = full.strip_prefix(&self.path_of(owner)).unwrap_or(name).trim_start_matches(platform::SEP).to_string();
                    self.found.entry(owner).or_default().0.push(Artifact {
                        path: full,
                        name: label,
                        what,
                        tool,
                        size: n.size,
                        back,
                        safety: if safe { "safe" } else { "review" },
                    });
                }
                continue;
            }
            if name.starts_with('.') || name == "node_modules" {
                continue;
            }
            newest = newest.max(self.visit(c, &full, repo));
        }
        if let Some(entry) = self.found.get_mut(&dir) {
            entry.1 = entry.1.max(newest);
        }
        newest
    }

    fn path_of(&self, idx: u32) -> String {
        self.arena.path_of(idx)
    }
}

pub fn projects(arena: &Arena) -> Vec<Project> {
    let mut finder = Finder { arena, found: HashMap::new() };
    finder.visit(0, &arena.root, None);
    let mut out: Vec<Project> = finder
        .found
        .into_iter()
        .map(|(idx, (mut artifacts, newest))| {
            artifacts.sort_by(|a, b| b.size.cmp(&a.size));
            let tools: BTreeSet<&'static str> = artifacts.iter().map(|a| a.tool).collect();
            Project {
                path: arena.path_of(idx),
                name: arena.node(idx).name.to_string(),
                tools: tools.into_iter().collect(),
                touched: (newest > 0).then_some(newest as u64),
                size: artifacts.iter().map(|a| a.size).sum(),
                artifacts,
            }
        })
        .collect();
    out.sort_by(|a, b| b.size.cmp(&a.size));
    out
}

type Spot = (&'static str, &'static str, &'static str, &'static str, bool);

fn spots() -> Vec<(PathBuf, Spot)> {
    let h = platform::home();
    let mut out: Vec<(PathBuf, Spot)> = Vec::new();
    let mut add = |p: PathBuf, spot: Spot| {
        if !out.iter().any(|(q, _)| *q == p) {
            out.push((p, spot));
        }
    };

    add(h.join(".cargo/registry"), ("Cargo registry", "Rust", "Downloaded crates", "Cargo downloads crates again when you build", true));
    add(h.join(".cargo/git"), ("Cargo git checkouts", "Rust", "Crates pulled from git", "Cargo fetches them again when you build", true));
    add(h.join(".npm/_cacache"), ("npm cache", "Node", "Downloaded packages", "npm downloads them again", true));
    add(h.join(".bun/install/cache"), ("Bun cache", "Node", "Downloaded packages", "Bun downloads them again", true));
    add(h.join(".yarn/berry/cache"), ("Yarn cache", "Node", "Downloaded packages", "Yarn downloads them again", true));
    add(h.join(".gradle/caches"), ("Gradle cache", "Java", "Dependencies and build cache", "Gradle downloads them again", true));
    add(h.join(".gradle/wrapper/dists"), ("Gradle versions", "Java", "Downloaded by gradlew", "gradlew downloads the version it needs", true));
    add(h.join(".m2/repository"), ("Maven repository", "Java", "Dependencies, and anything you installed locally", "Maven downloads them again. Local installs are lost", false));
    add(h.join("go/pkg/mod"), ("Go modules", "Go", "Downloaded modules", "Go downloads them again", true));
    add(h.join(".nuget/packages"), ("NuGet packages", ".NET", "Downloaded packages", "dotnet restore brings them back", true));
    add(h.join(".conda/pkgs"), ("Conda packages", "Python", "Downloaded packages", "Conda downloads them again", true));
    add(h.join(".pub-cache"), ("Pub cache", "Flutter", "Downloaded packages", "Run flutter pub get", true));
    add(h.join(".android/avd"), ("Android emulators", "Android", "Virtual devices and their data", "Create the devices again in Android Studio", false));
    add(h.join(".ollama/models"), ("Ollama models", "AI", "Downloaded models", "Run ollama pull again", false));
    add(h.join(".vagrant.d/boxes"), ("Vagrant boxes", "Vagrant", "Downloaded boxes", "Vagrant downloads them again", false));
    add(h.join(".platformio"), ("PlatformIO", "Embedded", "Toolchains and packages", "PlatformIO downloads them again", false));

    if cfg!(target_os = "macos") {
        let lib = h.join("Library");
        add(lib.join("Developer/Xcode/DerivedData"), ("Xcode derived data", "Xcode", "Builds and indexes", "Xcode rebuilds it", true));
        add(lib.join("Developer/Xcode/iOS DeviceSupport"), ("iOS device support", "Xcode", "Symbols for devices you connected", "Xcode copies them again when you connect a device", true));
        add(lib.join("Developer/Xcode/Archives"), ("Xcode archives", "Xcode", "Builds you archived for release", "These can't be rebuilt exactly", false));
        add(lib.join("Developer/CoreSimulator/Devices"), ("iOS simulators", "Xcode", "Simulators and their apps", "Create them again in Xcode", false));
        add(lib.join("Android/sdk"), ("Android SDK", "Android", "Platforms and build tools", "Install it again from Android Studio", false));
        add(lib.join("pnpm/store"), ("pnpm store", "Node", "Packages shared by your projects", "pnpm downloads them again", true));
        for (name, label, tool) in [("Homebrew", "Homebrew downloads", "Homebrew"), ("pip", "pip cache", "Python"), ("uv", "uv cache", "Python"), ("go-build", "Go build cache", "Go"), ("CocoaPods", "CocoaPods cache", "Xcode"), ("Yarn", "Yarn cache", "Node"), ("ms-playwright", "Playwright browsers", "Node"), ("JetBrains", "JetBrains caches", "JetBrains")] {
            add(lib.join("Caches").join(name), (label, tool, "Downloads and caches", "Downloaded again when needed", true));
        }
        add(h.join(".cache/uv"), ("uv cache", "Python", "Downloaded packages", "uv downloads them again", true));
        add(h.join(".cache/huggingface"), ("Hugging Face", "AI", "Downloaded models and datasets", "Downloaded again on next use, which can take hours", false));
    } else if cfg!(windows) {
        if let Some(local) = dirs::data_local_dir() {
            for (rel, label, tool) in [("npm-cache", "npm cache", "Node"), ("pnpm\\store", "pnpm store", "Node"), ("Yarn\\Cache", "Yarn cache", "Node"), ("pip\\Cache", "pip cache", "Python"), ("uv\\cache", "uv cache", "Python"), ("go-build", "Go build cache", "Go"), ("ms-playwright", "Playwright browsers", "Node"), ("electron\\Cache", "Electron downloads", "Node"), ("NuGet\\v3-cache", "NuGet cache", ".NET")] {
                add(local.join(rel), (label, tool, "Downloads and caches", "Downloaded again when needed", true));
            }
            add(local.join("Android\\Sdk"), ("Android SDK", "Android", "Platforms and build tools", "Install it again from Android Studio", false));
        }
        add(h.join(".cache\\huggingface"), ("Hugging Face", "AI", "Downloaded models and datasets", "Downloaded again on next use, which can take hours", false));
        add(h.join("scoop\\cache"), ("Scoop downloads", "Scoop", "Installers it already ran", "Downloaded again when needed", true));
    } else {
        let cache = dirs::cache_dir().unwrap_or_else(|| h.join(".cache"));
        let data = dirs::data_dir().unwrap_or_else(|| h.join(".local/share"));
        for (name, label, tool) in [("pip", "pip cache", "Python"), ("uv", "uv cache", "Python"), ("pypoetry", "Poetry cache", "Python"), ("yarn", "Yarn cache", "Node"), ("node-gyp", "node-gyp headers", "Node"), ("deno", "Deno cache", "Node"), ("electron", "Electron downloads", "Node"), ("electron-builder", "electron-builder tools", "Node"), ("ms-playwright", "Playwright browsers", "Node"), ("Cypress", "Cypress", "Node"), ("go-build", "Go build cache", "Go"), ("JetBrains", "JetBrains caches", "JetBrains"), ("composer", "Composer cache", "PHP"), ("ccache", "ccache", "C and C++"), ("sccache", "sccache", "Rust"), ("bazel", "Bazel output", "Bazel"), ("zig", "Zig cache", "Zig"), ("cargo-xwin", "Windows SDK for Cargo", "Rust")] {
            add(cache.join(name), (label, tool, "Downloads and caches", "Downloaded or rebuilt when needed", true));
        }
        for (name, label) in [("huggingface", "Hugging Face"), ("torch", "PyTorch hub"), ("whisper", "Whisper models")] {
            add(cache.join(name), (label, "AI", "Downloaded models and datasets", "Downloaded again on next use, which can take hours", false));
        }
        add(data.join("pnpm/store"), ("pnpm store", "Node", "Packages shared by your projects", "pnpm downloads them again", true));
        add(h.join("Android/Sdk"), ("Android SDK", "Android", "Platforms and build tools", "Install it again from Android Studio", false));
    }
    out
}

fn versions() -> Vec<(PathBuf, &'static str, &'static str, &'static str)> {
    let h = platform::home();
    let mut out = vec![
        (h.join(".rustup/toolchains"), "Rust", "Rust toolchain", "rustup toolchain install"),
        (h.join(".nvm/versions/node"), "Node", "Node version", "nvm install"),
        (h.join(".pyenv/versions"), "Python", "Python version", "pyenv install"),
        (h.join(".rbenv/versions"), "Ruby", "Ruby version", "rbenv install"),
        (h.join(".sdkman/candidates/java"), "Java", "Java version", "sdk install java"),
    ];
    if cfg!(target_os = "linux") {
        out.push((h.join(".local/share/fnm/node-versions"), "Node", "Node version", "fnm install"));
        out.push((h.join(".local/share/uv/python"), "Python", "Python version", "uv python install"));
        out.push((h.join(".local/share/mise/installs"), "mise", "Installed tool", "mise install"));
    }
    out
}

pub fn size_of(scan: Option<&Scan>, path: &Path) -> (u64, u64) {
    let text = platform::to_str(path);
    if let Some(arena) = scan.and_then(|s| s.arena()) {
        if let Some(i) = arena.find(&text) {
            let n = arena.node(i);
            return (n.size, n.newest as u64);
        }
    }
    let m = measure(path);
    (m.size, m.newest)
}

fn stores(scan: &Scan) -> Vec<Store> {
    let mut out = Vec::new();
    for (path, (name, tool, what, back, safe)) in spots() {
        if !path.exists() {
            continue;
        }
        let (size, _) = size_of(Some(scan), &path);
        if size > 0 {
            out.push(Store {
                path: platform::to_str(&path),
                name: name.into(),
                what,
                tool,
                size,
                back: back.into(),
                safety: if safe { "safe" } else { "review" },
            });
        }
    }
    for (dir, tool, what, command) in versions() {
        let Ok(reader) = std::fs::read_dir(&dir) else { continue };
        for entry in reader.flatten() {
            let path = entry.path();
            let Ok(meta) = std::fs::symlink_metadata(&path) else { continue };
            if !meta.is_dir() {
                continue;
            }
            let version = entry.file_name().to_string_lossy().to_string();
            let (size, _) = size_of(Some(scan), &path);
            if size > 0 {
                out.push(Store {
                    path: platform::to_str(&path),
                    back: format!("{command} {version}"),
                    name: version,
                    what,
                    tool,
                    size,
                    safety: "review",
                });
            }
        }
    }
    out.sort_by(|a, b| b.size.cmp(&a.size));
    out
}

#[tauri::command]
pub async fn dev_report(scan_id: String) -> Result<DevReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let scan = current(&scan_id).ok_or("This scan is closed. Scan the folder again.")?;
        let arena = scan.arena().ok_or("The scan is still running.")?;
        Ok(DevReport { projects: projects(arena), stores: stores(&scan) })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::walk::tests::{fixture, scan};

    fn all(files: &[(&str, usize)]) -> Vec<(String, String, String)> {
        let f = fixture(files);
        let arena = scan(f.path());
        let mut out: Vec<(String, String, String)> = projects(&arena)
            .into_iter()
            .flat_map(|p| p.artifacts.into_iter().map(move |a| (p.name.clone(), a.name.replace('\\', "/"), a.safety.to_string())))
            .collect();
        out.sort();
        out
    }

    fn row(a: &str, b: &str, c: &str) -> (String, String, String) {
        (a.into(), b.into(), c.into())
    }

    #[test]
    fn build_folders_need_a_project_next_to_them() {
        let got = all(&[
            ("thesis/main.tex", 10),
            ("thesis/build/main.pdf", 900),
            ("photos/dist/a.jpg", 900),
            ("target/plan.txt", 5),
            ("web/package.json", 5),
            ("web/dist/app.js", 100),
            ("web/node_modules/x/index.js", 100),
            ("web/node_modules/x/node_modules/y/index.js", 100),
            ("tool/Cargo.toml", 5),
            ("tool/target/debug/tool", 100),
        ]);
        assert_eq!(
            got,
            vec![row("tool", "target", "safe"), row("web", "dist", "review"), row("web", "node_modules", "safe")]
        );
    }

    #[test]
    fn hidden_app_folders_are_left_alone() {
        let got = all(&[
            (".cache/thing/data", 500),
            (".vscode/extensions/foo/package.json", 5),
            (".vscode/extensions/foo/node_modules/a.js", 500),
            ("App/resources/app/package.json", 5),
            ("App/resources/app/node_modules/a.js", 500),
        ]);
        assert!(got.is_empty(), "{got:?}");
    }

    #[test]
    fn environments_are_found_by_content_and_grouped_by_repository() {
        let got = all(&[
            ("mono/.git/HEAD", 5),
            ("mono/api/requirements.txt", 5),
            ("mono/api/my-env/pyvenv.cfg", 5),
            ("mono/api/my-env/lib/a.py", 500),
            ("mono/web/package.json", 5),
            ("mono/web/.next/a.js", 500),
        ]);
        assert_eq!(got, vec![row("mono", "api/my-env", "review"), row("mono", "web/.next", "safe")]);
    }
}
