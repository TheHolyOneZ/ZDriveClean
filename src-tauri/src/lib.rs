mod apps;
mod cleanup;
mod dedup;
mod drives;
mod queue;
mod scanner;
mod suggestions;
mod tree;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            drives::list_drives,
            scanner::scan_path,
            scanner::cancel_scan,
            scanner::get_scan_tree,
            scanner::get_subtree,
            scanner::open_in_explorer,
            scanner::get_top_files,
            queue::mark,
            queue::unmark,
            queue::get_queue,
            queue::is_marked,
            cleanup::execute_cleanup,
            cleanup::trash_paths,
            suggestions::suggest_cleanups,
            dedup::find_duplicates,
            apps::list_installed_apps,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
