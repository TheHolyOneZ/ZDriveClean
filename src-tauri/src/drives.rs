use serde::{Deserialize, Serialize};
use sysinfo::Disks;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Drive {
    pub name: String,
    pub mount: String,
    pub total_bytes: u64,
    pub available_bytes: u64,
    pub used_bytes: u64,
}

#[tauri::command]
pub fn list_drives() -> Vec<Drive> {
    let disks = Disks::new_with_refreshed_list();
    disks
        .iter()
        .map(|d| {
            let total = d.total_space();
            let available = d.available_space();
            Drive {
                name: d.name().to_string_lossy().to_string(),
                mount: d.mount_point().to_string_lossy().to_string(),
                total_bytes: total,
                available_bytes: available,
                used_bytes: total.saturating_sub(available),
            }
        })
        .collect()
}
