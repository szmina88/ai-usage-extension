# Copyright 2026 szmina
# SPDX-License-Identifier: Apache-2.0
"""Build the two offline guides from reviewed Markdown and static illustrations."""

from html import escape
import json
from pathlib import Path
import posixpath
import struct
from urllib.parse import quote, urlsplit
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

from markdown import markdown

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
PACKAGE = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
VERSION = "v" + PACKAGE["version"]
REPO = PACKAGE["homepage"].split("#")[0]
TOPICS = ["guide", "privacy", "architecture", "data", "development", "testing", "release"]
SHARED = {"contribute": "CONTRIBUTING.md", "security": "SECURITY.md", "changes": "CHANGELOG.md"}
LANGUAGES = {"zh-CN": "index.html", "en": "en.html"}
FILES = ["PRIVACY.md", "LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.txt", "public/icon/48.png"]
NAMES = {
    "zh-CN": ["项目概览", "安装与使用", "数据和隐私", "系统架构", "消息与数据格式",
              "开发指南", "测试指南", "发布与回退", "贡献指南", "安全问题报告", "版本记录"],
    "en": ["Overview", "Installation and use", "Data and privacy", "Architecture", "Data formats",
           "Development", "Testing", "Release and rollback", "Contributing", "Security", "Changelog"],
}


def chapters(lang):
    return {
        "home": "README.md" if lang == "zh-CN" else "README.en.md",
        **{key: f"docs/{lang}/{key}.md" for key in TOPICS},
        **SHARED,
    }


def target(page, url, lang):
    if urlsplit(url).scheme == "https":
        return url
    name = posixpath.normpath(posixpath.join(posixpath.dirname(page), url))
    for code in [lang, *[other for other in LANGUAGES if other != lang]]:
        for key, path in chapters(code).items():
            if name == path:
                return ("" if code == lang else LANGUAGES[code]) + "#" + key
    if name in FILES or name.startswith("docs/assets/"):
        return name
    # Code links use the release tag so the reader always sees the matching source.
    kind = "tree" if (ROOT / name).is_dir() else "blob"
    return f"{REPO}/{kind}/{VERSION}/{quote(name)}"


def chapter(page, key, title, lang, number):
    raw = (ROOT / page).read_text(encoding="utf-8")
    body = markdown(raw, extensions=["tables", "fenced_code", "sane_lists"])
    tree = ET.fromstring(f'<section id="{key}">{body}</section>')
    if key == "changes":
        tree[0].text = title
        keep = [tree[0]]
        language = "zh-CN"
        for node in list(tree)[1:]:
            if node.tag == "h2":
                language = "zh-CN"
                keep.append(node)
                continue
            if node.tag == "h3" and node.text in ("Changes in 2.0.1", "First public release"):
                language = "en"
            if language == lang:
                keep.append(node)
        tree[:] = keep
    elif key in SHARED:
        tree[0].text = title
        # These files have a Chinese section followed by its English translation.
        first_en = {"security": "Report a security concern",
                    "contribute": "Report a problem"}[key]
        split = next(i for i, item in enumerate(tree)
                     if item.tag in ("h2", "h3") and item.text == first_en)
        first = 1
        tree[:] = tree[:first] + (tree[first:split] if lang == "zh-CN" else tree[split:])
    elif tree[1].tag == "p" and tree[1].find("a") is not None:
        tree.remove(tree[1])  # The sidebar provides the language and chapter links.
    for a in tree.iter("a"):
        a.set("href", target(page, a.get("href"), lang))
    for img in tree.iter("img"):
        src = target(page, img.get("src"), lang)
        if not src.startswith("docs/assets/"):
            raise ValueError(f"Unexpected image {src}")
        img.set("src", src)
        # Reserve space so switching languages does not shift the selected chapter.
        if src.endswith(".png"):
            width, height = struct.unpack(">II", (ROOT / src).read_bytes()[16:24])
        else:
            attrs = ET.parse(ROOT / src).getroot().attrib
            width, height = attrs["width"], attrs["height"]
        img.set("width", str(width))
        img.set("height", str(height))
    for item in tree.iter("li"):
        if (item.text or "").startswith("[ ] "):
            item.text = "☐ " + item.text[4:]
    other = "en" if lang == "zh-CN" else "zh-CN"
    label = "English" if other == "en" else "简体中文"
    header = ET.Element("header")
    ET.SubElement(header, "span").text = f"{number:02}   /   {title}"
    ET.SubElement(header, "a", href=LANGUAGES[other] + "#" + key).text = label
    tree.insert(0, header)
    return ET.tostring(tree, encoding="unicode", method="html")


def render(lang):
    cn = lang == "zh-CN"
    name = "AI 用量统计" if cn else "AI Usage Stats"
    title = "使用与开发手册" if cn else "User and developer handbook"
    groups = ["开始使用", "开发与测试", "项目维护"] if cn else ["Get started", "Build and test", "Maintain"]
    note = ("本手册可离线阅读。访问源码和下载文件需要联网。" if cn else
            "Read offline. Source links and downloads require an internet connection.")
    menu, contents = [], []
    for index, ((key, page), label) in enumerate(zip(chapters(lang).items(), NAMES[lang], strict=True)):
        if index in (0, 3, 8):
            menu.append(f'<strong>{groups[(0, 3, 8).index(index)]}</strong>')
        menu.append(f'<a href="#{key}"><span>{index + 1:02}</span>{escape(label)}</a>')
        contents.append(chapter(page, key, label, lang, index + 1))
    return f"""<!doctype html>
<html lang="{lang}"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; img-src 'self'">
<title>{name} · {title} · {VERSION}</title>
<link rel="stylesheet" href="handbook.css">
</head><body>
<aside>
<div class="brand"><img src="public/icon/48.png" width="38" height="38" alt="">
<div><b>{name}</b><small>{title}</small></div></div>
<nav aria-label="{title}">{''.join(menu)}</nav>
<footer><a href="{REPO}">{VERSION} · szmina</a> · <a href="LICENSE">Apache-2.0</a>
<p>{note}</p></footer>
</aside>
<main>{''.join(contents)}</main>
</body></html>
"""


def build():
    # An explicit file list keeps local exports and temporary screenshots out of the ZIP.
    names = set(FILES)
    for lang in LANGUAGES:
        names.update(chapters(lang).values())
        names.update([f"docs/assets/architecture-{lang}.svg", f"docs/assets/panels-{lang}.png"])
    entries = {name: (ROOT / name).read_bytes() for name in names}
    entries["handbook.css"] = (ROOT / "scripts/handbook.css").read_bytes()
    for lang, filename in LANGUAGES.items():
        entries[filename] = render(lang).encode("utf-8")
    DIST.mkdir(exist_ok=True)
    dest = DIST / f"{PACKAGE['name']}-docs-{VERSION}.zip"
    with ZipFile(dest, "w") as archive:
        for name, content in sorted(entries.items()):
            info = ZipInfo(name)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, content, compress_type=ZIP_DEFLATED)
    print(f"Created {dest.name} with {len(entries)} files")


if __name__ == "__main__":
    build()
