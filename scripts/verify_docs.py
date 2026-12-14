# Copyright 2026 szmina
# SPDX-License-Identifier: Apache-2.0
"""Check bilingual topic coverage, relative links and local illustrations."""

import json
from pathlib import Path
import re
import struct
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def check_image(path):
    if path.suffix == ".svg":
        tree = ElementTree.parse(path)
        for node in tree.iter():
            require(node.tag.split("}")[-1] not in {"script", "image", "foreignObject"},
                    f"External or dynamic content in {path}")
            for key in node.attrib:
                require(not key.lower().startswith("on") and not key.endswith("href"),
                        f"Unexpected attribute in {path}")
    elif path.suffix == ".png":
        data = path.read_bytes()
        require(data.startswith(b"\x89PNG\r\n\x1a\n"), f"Bad PNG in {path}")
        offset = 8
        while offset < len(data):
            size, kind = struct.unpack(">I4s", data[offset:offset + 8])
            require(kind not in {b"tEXt", b"zTXt", b"iTXt", b"eXIf"}, f"Check metadata in {path}")
            offset += size + 12
        require(offset == len(data), f"Truncated PNG in {path}")
    else:
        raise ValueError(f"Review image type for {path}")


def check_docs():
    topics = {p.name for p in (DOCS / "en").glob("*.md")}
    require(topics and topics == {p.name for p in (DOCS / "zh-CN").glob("*.md")},
            "The two language editions cover different topics")
    pages = list(ROOT.glob("*.md")) + list(DOCS.rglob("*.md"))
    files = set()
    refs = 0
    package = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    for page in pages:
        text = page.read_text(encoding="utf-8")
        require(text.startswith("# "), f"Missing title in {page}")
        require(text.count("```") % 2 == 0, f"Unclosed code sample in {page}")
        for image, url in re.findall(r"(!?)\[[^\]]*\]\(([^)]+)\)", text):
            parts = urlsplit(url)
            if parts.scheme:
                require(parts.scheme == "https" and not image, f"Check link {url} in {page}")
                continue
            dest = (page.parent / unquote(parts.path)).resolve()
            require(dest.is_relative_to(ROOT) and dest.exists(), f"Broken link {url} in {page}")
            refs += 1
            if image:
                files.add(dest)
        for script in re.findall(r"\bnpm run ([\w:-]+)", text):
            require(script in package["scripts"], f"Unknown script {script} in {page}")
    for image in files:
        check_image(image)
    print(f"{len(pages)} pages, {len(topics)} paired topics, {refs} local links, {len(files)} images")


if __name__ == "__main__":
    check_docs()
