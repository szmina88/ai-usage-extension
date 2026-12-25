# Copyright 2026 szmina
# SPDX-License-Identifier: Apache-2.0
"""Check both local WXT builds and write a checksum file for GitHub Releases."""

from hashlib import sha256
import json
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
PACKAGE = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
LOCALES = {"en", "ja", "ko", "zh_CN", "zh_TW"}
GOOGLE = {"https://gemini.google.com/*", "https://one.google.com/*"}
CHAT = {"https://chatgpt.com/*"}
NOTICES = {"LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.txt"}


def check(condition, detail):
    if not condition:
        raise ValueError(detail)


def verify(browser):
    base = f"{PACKAGE['name']}-{browser}-v{PACKAGE['version']}"
    folder = DIST / browser / base
    archive = folder.parent / (base + ".zip")
    installed = {p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file()}
    with ZipFile(archive) as bundle:
        names = bundle.namelist()
        check(len(names) == len(set(names)), "Duplicate archive member")
        check(set(names) == installed, f"{browser} ZIP differs from the unpacked folder")
        for name in names:
            check("\\" not in name and ":" not in name and not name.startswith("/")
                  and ".." not in name.split("/"), f"Invalid path {name}")
            check(name in NOTICES or name.endswith((".html", ".js", ".css", ".png"))
                  or name == "manifest.json"
                  or name in {f"_locales/{locale}/messages.json" for locale in LOCALES},
                  f"Unexpected file {name}")
            check(bundle.read(name) == (folder / name).read_bytes(), f"Stale file {name}")
        for name in NOTICES:
            check(bundle.read(name) == (ROOT / name).read_bytes(), f"Missing or stale {name}")

        manifest = json.loads(bundle.read("manifest.json"))
        check(manifest["version"] == PACKAGE["version"], "Version mismatch")
        check(manifest["manifest_version"] == 3, "Expected Manifest V3")
        check(set(manifest["permissions"]) == {"storage", "sidePanel", "alarms"}, "Review permissions")
        check(set(manifest["host_permissions"]) == GOOGLE, "Review host permissions")
        check(not any(manifest.get(k) for k in (
            "optional_permissions", "optional_host_permissions", "externally_connectable",
            "update_url", "key", "web_accessible_resources"
        )), "Review additional manifest capabilities")
        expected = {
            "init-hook": (CHAT, "MAIN", "document_start"),
            "usage": (CHAT, "ISOLATED", "document_idle"),
            "gemini-hook": (GOOGLE, "MAIN", "document_start"),
            "gemini": (GOOGLE, "ISOLATED", "document_idle"),
        }
        check(len(manifest["content_scripts"]) == len(expected), "Unexpected script count")
        for item in manifest["content_scripts"]:
            (script,) = item["js"]
            hosts, world, phase = expected.pop(Path(script).stem)
            check(script in installed and set(item["matches"]) == hosts
                  and item["world"] == world and item["run_at"] == phase
                  and not item.get("all_frames"), f"Check registration for {script}")
        pages = [manifest["action"]["default_popup"], manifest["side_panel"]["default_path"],
                 manifest["options_ui"]["page"], manifest["background"]["service_worker"]]
        for name in pages + list(manifest["icons"].values()):
            check(name in installed, f"Missing entry {name}")
        check(manifest["default_locale"] in LOCALES, "Unsupported default locale")
        for locale in LOCALES:
            messages = json.loads(bundle.read(f"_locales/{locale}/messages.json"))
            check(0 < len(messages["extName"]["message"]) <= 75, f"Check name for {locale}")
            check(0 < len(messages["extDescription"]["message"]) <= 132,
                  f"Check description for {locale}")
    digest = sha256(archive.read_bytes()).hexdigest()
    print(f"{browser} | {len(names)} files | {digest}")
    return f"{digest}  {archive.name}"


if __name__ == "__main__":
    lock = json.loads((ROOT / "package-lock.json").read_text(encoding="utf-8"))
    for key in ("name", "version", "license"):
        check(PACKAGE[key] == lock["packages"][""][key], f"Lockfile mismatch for {key}")
    checksums = [verify(browser) for browser in ("chrome", "edge")]
    (DIST / "SHA256SUMS.txt").write_bytes(("\n".join(checksums) + "\n").encode("utf-8"))
