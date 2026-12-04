"""Export a pinned Harbor dataset inside an unpublished evaluation checkout."""

import argparse
import re
import subprocess
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkout", required=True, type=Path)
    parser.add_argument("--dataset", required=True)
    parser.add_argument("--tasks", required=True, type=int)
    parser.add_argument("--harbor-version", required=True)
    args = parser.parse_args()

    dataset = re.fullmatch(r"[a-z0-9][a-z0-9-]*/([a-z0-9][a-z0-9-]*)@sha256:[a-f0-9]{64}", args.dataset)
    if dataset is None:
        parser.error("dataset must be an org/name pinned by its full SHA-256")
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", args.harbor_version):
        parser.error("harbor-version must be a fixed release number")
    if args.tasks < 1:
        parser.error("tasks must be positive")

    checkout = args.checkout.resolve(strict=True)
    data_root = checkout / ".frontier-data"
    if not checkout.is_dir() or data_root.exists() or data_root.is_symlink():
        parser.error("checkout must be an existing staging directory with no exported data")
    subprocess.run(
        [
            "uvx", "--from", "harbor==" + args.harbor_version,
            "harbor", "datasets", "download", args.dataset,
            "--output-dir", str(data_root),
        ],
        cwd=checkout,
        check=True,
    )

    task_path = data_root / dataset[1]
    if not task_path.is_dir() or task_path.is_symlink():
        parser.exit(1, f"Harbor did not export {task_path}\n")
    tasks = [
        task for task in task_path.iterdir()
        if task.is_dir() and not task.is_symlink() and (task / "task.toml").is_file()
    ]
    if len(tasks) != args.tasks:
        parser.exit(1, f"Harbor exported {len(tasks)} tasks, expected {args.tasks}\n")
    print(task_path.relative_to(checkout))


if __name__ == "__main__":
    main()
