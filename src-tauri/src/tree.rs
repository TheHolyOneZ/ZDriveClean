use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TreeNode {
    pub name: String,
    pub path: String,
    pub size: u64,
    pub is_dir: bool,
    pub child_count: usize,
    pub children: Vec<TreeNode>,
    pub modified: Option<u64>,
}

impl TreeNode {
    pub fn new_file(name: String, path: String, size: u64, modified: Option<u64>) -> Self {
        TreeNode {
            name,
            path,
            size,
            is_dir: false,
            child_count: 0,
            children: Vec::new(),
            modified,
        }
    }
}
