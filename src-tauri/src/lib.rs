mod apps;
mod cleanup;
mod dedup;
mod dev;
mod drives;
mod erase;
mod kinds;
mod platform;
mod queue;
mod scanner;
mod search;
mod suggestions;
mod tree;
mod versions;
mod walk;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            drives::list_drives,
            drives::app_info,
            drives::complete_path,
            scanner::scan_path,
            scanner::cancel_scan,
            scanner::release_scan,
            scanner::get_scan_tree,
            scanner::get_subtree,
            scanner::get_map,
            scanner::get_crumbs,
            scanner::get_top_files,
            search::search_items,
            dev::dev_report,
            queue::mark,
            queue::unmark,
            queue::get_queue,
            cleanup::trash_paths,
            erase::delete_paths,
            cleanup::trash_preflight,
            cleanup::restore_paths,
            cleanup::open_trash,
            cleanup::open_in_explorer,
            cleanup::open_link,
            suggestions::suggest_cleanups,
            dedup::find_duplicates,
            apps::list_installed_apps,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
