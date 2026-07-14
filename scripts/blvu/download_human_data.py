from huggingface_hub import snapshot_download

path = snapshot_download(
    repo_id="berkeley-hci/Reduced-A11y-CUA",
    repo_type="dataset",
    local_dir="datasets/a11y-cua/reduced",
    allow_patterns=["BLVU/**", "SU/**"],
    ignore_patterns=["*_a11y_tree.json", "*/web_logs/*", "*.mp4", "*.wav"],
    max_workers=8,
)
print("DONE ->", path)
