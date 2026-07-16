#!/usr/bin/env python3
"""Validate asset provenance, visual coverage, local files, and hotlinks."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any


ASSET_URL_RE = re.compile(
    r"https?://[^\s\"'<>]+\.(?:png|jpe?g|webp|gif|svg|glb|gltf|fbx|obj|mp3|wav|ogg|flac|woff2?|ttf)(?:\?[^\s\"'<>]*)?",
    re.IGNORECASE,
)
TEXT_SUFFIXES = {
    ".html",
    ".css",
    ".scss",
    ".sass",
    ".less",
    ".js",
    ".jsx",
    ".mjs",
    ".cjs",
    ".ts",
    ".tsx",
    ".vue",
    ".svelte",
    ".json",
    ".gd",
    ".cs",
}
SKIP_DIRS = {".git", "node_modules", "dist", "build", ".next", ".cache", "coverage"}
ORIGINS = {"downloaded", "generated", "user-provided", "original"}
PRIORITIES = {"hero", "major", "minor", "structural"}
STRATEGIES = ORIGINS | {"code-primitive", "placeholder"}
BLOCKED_LICENSE_MARKERS = (
    "unknown",
    "unclear",
    "all rights reserved",
    "noncommercial",
    "non-commercial",
    "non commercial",
    "cc-by-nc",
    "cc by-nc",
    "cc by nc",
    "cc-by-nd",
    "cc by-nd",
    "cc by nd",
    "no derivatives",
    "no-derivatives",
    "editorial",
    "personal use",
    "royalty-free",
    "royalty free",
    "standard license",
)
REVIEW_LICENSE_MARKERS = (
    "sharealike",
    "share-alike",
    "share alike",
    "cc-by-sa",
    "cc by-sa",
    "cc by sa",
    "gpl",
    "custom",
    "proprietary",
)
OPEN_LICENSE_MARKERS = (
    "cc0",
    "creative commons zero",
    "creative commons 0",
    "public domain",
    "cc-by",
    "cc by",
    "creative commons attribution",
    "oga-by",
    "oga by",
    "mit",
    "apache",
    "isc",
    "ofl",
    "open font",
    "bsd",
    "mpl",
    "unlicense",
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Validate a game's asset-manifest.json and reject untracked visual shortcuts."
    )
    parser.add_argument("project_root", type=Path, help="Root of the game project")
    parser.add_argument(
        "--manifest",
        type=Path,
        help="Manifest path; defaults to <project_root>/asset-manifest.json",
    )
    parser.add_argument(
        "--allow-no-downloaded",
        action="store_true",
        help="Allow projects containing no downloaded third-party asset",
    )
    parser.add_argument(
        "--allow-restricted",
        action="store_true",
        help="Allow NC, ND, GPL, ShareAlike, custom, or unclear licenses after explicit review",
    )
    parser.add_argument(
        "--allow-major-primitives",
        action="store_true",
        help="Allow hero or major roles implemented as code primitives after explicit approval",
    )
    parser.add_argument(
        "--skip-hotlink-scan",
        action="store_true",
        help="Skip scanning source files for direct remote asset URLs",
    )
    return parser.parse_args()


def is_http_url(value: Any) -> bool:
    return isinstance(value, str) and value.startswith(("https://", "http://"))


def nonempty_string(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip())


def validate_local_paths(
    root: Path, asset_id: str, paths: Any, errors: list[str]
) -> None:
    if not isinstance(paths, list) or not paths:
        errors.append(f"asset {asset_id!r}: local_paths must be a non-empty list")
        return

    for raw_path in paths:
        if not nonempty_string(raw_path):
            errors.append(f"asset {asset_id!r}: local_paths contains an invalid value")
            continue
        relative = Path(raw_path)
        if relative.is_absolute() or ".." in relative.parts:
            errors.append(f"asset {asset_id!r}: local path must stay inside the project: {raw_path}")
            continue
        resolved = (root / relative).resolve()
        try:
            resolved.relative_to(root)
        except ValueError:
            errors.append(f"asset {asset_id!r}: local path escapes the project: {raw_path}")
            continue
        if not resolved.exists():
            errors.append(f"asset {asset_id!r}: local path does not exist: {raw_path}")


def validate_assets(
    root: Path, data: dict[str, Any], allow_restricted: bool, errors: list[str], warnings: list[str]
) -> tuple[set[str], int]:
    assets = data.get("assets")
    if not isinstance(assets, list) or not assets:
        errors.append("assets must be a non-empty list")
        return set(), 0

    ids: set[str] = set()
    downloaded_count = 0

    for index, asset in enumerate(assets):
        label = f"assets[{index}]"
        if not isinstance(asset, dict):
            errors.append(f"{label} must be an object")
            continue

        asset_id = asset.get("id")
        if not nonempty_string(asset_id):
            errors.append(f"{label}.id must be a non-empty string")
            asset_id = label
        elif asset_id in ids:
            errors.append(f"duplicate asset id: {asset_id}")
        else:
            ids.add(asset_id)

        origin = asset.get("origin")
        if origin not in ORIGINS:
            errors.append(f"asset {asset_id!r}: origin must be one of {sorted(ORIGINS)}")

        if not nonempty_string(asset.get("kind")):
            errors.append(f"asset {asset_id!r}: kind is required")
        if not isinstance(asset.get("used_for"), list) or not asset.get("used_for"):
            errors.append(f"asset {asset_id!r}: used_for must be a non-empty list")

        validate_local_paths(root, str(asset_id), asset.get("local_paths"), errors)

        if origin == "downloaded":
            downloaded_count += 1
            for field in ("author", "license"):
                if not nonempty_string(asset.get(field)):
                    errors.append(f"asset {asset_id!r}: {field} is required for downloaded assets")
            for field in ("source_url", "license_url"):
                if not is_http_url(asset.get(field)):
                    errors.append(f"asset {asset_id!r}: {field} must be an HTTP(S) URL")

            license_name = str(asset.get("license", "")).lower()
            blocked = any(marker in license_name for marker in BLOCKED_LICENSE_MARKERS)
            review = any(marker in license_name for marker in REVIEW_LICENSE_MARKERS)
            recognized_open = any(marker in license_name for marker in OPEN_LICENSE_MARKERS)
            if (blocked or review or not recognized_open) and not allow_restricted:
                errors.append(
                    f"asset {asset_id!r}: license {asset.get('license')!r} is restricted, complex, "
                    "or not recognized as open; explicit review and --allow-restricted are required"
                )
            elif blocked or review or not recognized_open:
                warnings.append(
                    f"asset {asset_id!r}: restricted, complex, or unrecognized license explicitly allowed"
                )

        if origin == "generated":
            for field in ("generator", "prompt"):
                if not nonempty_string(asset.get(field)):
                    errors.append(f"asset {asset_id!r}: {field} is required for generated assets")

    return ids, downloaded_count


def validate_requirements(
    data: dict[str, Any], asset_ids: set[str], allow_major_primitives: bool, errors: list[str]
) -> None:
    requirements = data.get("visual_requirements")
    if not isinstance(requirements, list) or not requirements:
        errors.append("visual_requirements must be a non-empty list")
        return

    requirement_ids: set[str] = set()
    for index, requirement in enumerate(requirements):
        label = f"visual_requirements[{index}]"
        if not isinstance(requirement, dict):
            errors.append(f"{label} must be an object")
            continue

        requirement_id = requirement.get("id")
        if not nonempty_string(requirement_id):
            errors.append(f"{label}.id must be a non-empty string")
        elif requirement_id in requirement_ids:
            errors.append(f"duplicate visual requirement id: {requirement_id}")
        else:
            requirement_ids.add(requirement_id)

        if not nonempty_string(requirement.get("role")):
            errors.append(f"{label}.role must be a non-empty string")

        priority = requirement.get("priority")
        strategy = requirement.get("strategy")
        if priority not in PRIORITIES:
            errors.append(f"{label}.priority must be one of {sorted(PRIORITIES)}")
        if strategy not in STRATEGIES:
            errors.append(f"{label}.strategy must be one of {sorted(STRATEGIES)}")
            continue
        if strategy == "placeholder":
            errors.append(f"{label}: placeholder strategy is forbidden in a final build")
        if priority in {"hero", "major"} and strategy == "code-primitive" and not allow_major_primitives:
            errors.append(
                f"{label}: {priority} role cannot use code-primitive without --allow-major-primitives"
            )
        if strategy == "code-primitive" and not nonempty_string(requirement.get("exception")):
            errors.append(f"{label}: code-primitive requires a written exception")

        linked_ids = requirement.get("asset_ids")
        if strategy in ORIGINS:
            if not isinstance(linked_ids, list) or not linked_ids:
                errors.append(f"{label}: strategy {strategy!r} requires asset_ids")
                continue
            for linked_id in linked_ids:
                if linked_id not in asset_ids:
                    errors.append(f"{label}: unknown asset id {linked_id!r}")
        elif linked_ids not in (None, []):
            errors.append(f"{label}: {strategy!r} should not reference asset_ids")


def scan_hotlinks(root: Path, manifest: Path) -> list[str]:
    findings: list[str] = []
    for path in root.rglob("*"):
        if not path.is_file() or path.suffix.lower() not in TEXT_SUFFIXES:
            continue
        if any(part in SKIP_DIRS for part in path.relative_to(root).parts):
            continue
        if path.resolve() == manifest.resolve():
            continue
        try:
            content = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        for match in ASSET_URL_RE.finditer(content):
            line = content.count("\n", 0, match.start()) + 1
            findings.append(f"{path.relative_to(root)}:{line}: {match.group(0)}")
    return findings


def main() -> int:
    args = parse_args()
    root = args.project_root.expanduser().resolve()
    manifest = (args.manifest or root / "asset-manifest.json").expanduser().resolve()
    errors: list[str] = []
    warnings: list[str] = []

    if not root.is_dir():
        print(f"ERROR: project root is not a directory: {root}", file=sys.stderr)
        return 2
    if not manifest.is_file():
        print(f"ERROR: asset manifest not found: {manifest}", file=sys.stderr)
        return 2

    try:
        data = json.loads(manifest.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"ERROR: cannot read valid JSON from {manifest}: {exc}", file=sys.stderr)
        return 2
    if not isinstance(data, dict):
        print("ERROR: manifest root must be an object", file=sys.stderr)
        return 2

    if data.get("version") != 1:
        errors.append("version must be 1")
    if not nonempty_string(data.get("art_direction")):
        errors.append("art_direction must be a non-empty string")

    asset_ids, downloaded_count = validate_assets(
        root, data, args.allow_restricted, errors, warnings
    )
    if downloaded_count == 0 and not args.allow_no_downloaded:
        errors.append("at least one downloaded asset is required (or use --allow-no-downloaded explicitly)")

    validate_requirements(data, asset_ids, args.allow_major_primitives, errors)

    if not args.skip_hotlink_scan:
        hotlinks = scan_hotlinks(root, manifest)
        for finding in hotlinks:
            errors.append(f"remote asset hotlink found: {finding}")

    for warning in warnings:
        print(f"WARNING: {warning}")
    if errors:
        for error in errors:
            print(f"ERROR: {error}", file=sys.stderr)
        print(f"Asset validation failed with {len(errors)} error(s).", file=sys.stderr)
        return 1

    requirement_count = len(data.get("visual_requirements", []))
    print(
        f"Asset validation passed: {len(asset_ids)} asset(s), "
        f"{downloaded_count} downloaded, {requirement_count} visual requirement(s)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
