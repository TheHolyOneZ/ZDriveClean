use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
#[repr(u8)]
pub enum Kind {
    Video,
    Image,
    Audio,
    Archive,
    Disk,
    Document,
    Code,
    Program,
    Data,
    Other,
}

pub const KIND_COUNT: usize = 10;

pub const ALL: [Kind; KIND_COUNT] = [
    Kind::Video,
    Kind::Image,
    Kind::Audio,
    Kind::Archive,
    Kind::Disk,
    Kind::Document,
    Kind::Code,
    Kind::Program,
    Kind::Data,
    Kind::Other,
];

pub fn extension(name: &str) -> Option<&str> {
    let dot = name.rfind('.')?;
    if dot == 0 || dot + 1 == name.len() {
        return None;
    }
    Some(&name[dot + 1..])
}

pub fn kind_of(name: &str) -> Kind {
    let Some(ext) = extension(name) else { return Kind::Other };
    if ext.len() > 12 {
        return Kind::Other;
    }
    let ext = ext.to_ascii_lowercase();
    match ext.as_str() {
        "mp4" | "mkv" | "mov" | "avi" | "webm" | "m4v" | "wmv" | "flv" | "mts" | "m2ts" | "mpg"
        | "mpeg" | "3gp" | "ogv" | "vob" | "insv" | "braw" => Kind::Video,
        "jpg" | "jpeg" | "png" | "gif" | "webp" | "heic" | "heif" | "avif" | "tif" | "tiff"
        | "bmp" | "svg" | "raw" | "cr2" | "cr3" | "nef" | "arw" | "dng" | "raf" | "orf" | "psd"
        | "psb" | "xcf" | "kra" | "ai" | "ico" | "icns" | "exr" | "hdr" | "blend" | "dds" | "tga" => {
            Kind::Image
        }
        "mp3" | "flac" | "wav" | "ogg" | "opus" | "m4a" | "aac" | "wma" | "aif" | "aiff" | "alac"
        | "mid" | "midi" | "ape" => Kind::Audio,
        "zip" | "tar" | "gz" | "tgz" | "xz" | "txz" | "bz2" | "tbz" | "zst" | "7z" | "rar" | "lz4"
        | "lzma" | "br" | "cab" | "cpio" => Kind::Archive,
        "iso" | "img" | "vdi" | "vmdk" | "qcow2" | "qcow" | "vhd" | "vhdx" | "hdd" | "ova" | "ovf"
        | "sparseimage" | "sparsebundle" | "wim" | "esd" | "vmem" | "vmsn" => Kind::Disk,
        "pdf" | "doc" | "docx" | "odt" | "rtf" | "txt" | "md" | "xls" | "xlsx" | "ods" | "csv"
        | "ppt" | "pptx" | "odp" | "epub" | "mobi" | "azw3" | "tex" | "pages" | "numbers"
        | "key" | "djvu" | "ttf" | "otf" | "woff" | "woff2" => Kind::Document,
        "rs" | "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" | "py" | "pyi" | "go" | "c" | "h"
        | "cc" | "cpp" | "hpp" | "cs" | "java" | "kt" | "kts" | "swift" | "m" | "mm" | "rb"
        | "php" | "lua" | "sh" | "fish" | "zsh" | "ps1" | "html" | "css" | "scss" | "vue"
        | "svelte" | "sql" | "json" | "yaml" | "yml" | "toml" | "xml" | "map" | "zig" | "hs"
        | "ex" | "exs" | "dart" | "gd" | "ipynb" | "lock" => Kind::Code,
        "exe" | "msi" | "dll" | "so" | "dylib" | "a" | "lib" | "o" | "obj" | "rlib" | "rmeta"
        | "pdb" | "deb" | "rpm" | "appimage" | "flatpak" | "flatpakref" | "snap" | "dmg" | "pkg"
        | "apk" | "aab" | "ipa" | "jar" | "war" | "whl" | "pyc" | "wasm" | "class" | "msix"
        | "appx" | "ko" | "node" => Kind::Program,
        "db" | "sqlite" | "sqlite3" | "mdb" | "ldb" | "log" | "dump" | "bak" | "dat" | "bin"
        | "pak" | "pack" | "idx" | "npy" | "npz" | "parquet" | "arrow" | "h5" | "hdf5"
        | "safetensors" | "gguf" | "ggml" | "ckpt" | "pt" | "pth" | "onnx" | "tfrecord" | "pkl"
        | "vpk" | "wad" | "bsp" | "unity3d" | "assets" | "ress" | "uasset" | "ucas" | "utoc"
        | "journal" | "cache" | "core" | "tmp" | "part" | "swp" => Kind::Data,
        _ => Kind::Other,
    }
}
