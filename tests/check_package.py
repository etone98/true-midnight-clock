#!/usr/bin/env python3
"""Static sanity checks for the plasmoid package.

Run:  python3 tests/check_package.py

This is NOT a QML compiler - it can't catch everything. It catches the dull,
mechanical mistakes that otherwise cost a restart-and-look cycle: invalid JSON/XML,
config keys that don't match between the schema and the QML, unbalanced brackets,
missing files, and a missing QML-library pragma.
"""
import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PKG = ROOT / "local.truemidnightclock"
UI = PKG / "contents" / "ui"

errors = []
ok_count = 0


def check(cond, msg):
    global ok_count
    if cond:
        ok_count += 1
        print("  ok    " + msg)
    else:
        errors.append(msg)
        print("  FAIL  " + msg)


def strip_qml_noise(text):
    """Blank out comments, string literals and regex literals (single pass scanner),
    so bracket counting only sees real code. Handles '//' inside strings, quotes
    inside comments, and /regex/ literals."""
    out = []
    i, n = 0, len(text)
    prev_sig = ""  # last significant (non-space) char emitted, to spot regex literals
    while i < n:
        c = text[i]
        nxt = text[i + 1] if i + 1 < n else ""
        if c == "/" and nxt == "/":                      # line comment
            while i < n and text[i] != "\n":
                i += 1
            continue
        if c == "/" and nxt == "*":                      # block comment
            j = text.find("*/", i + 2)
            i = n if j < 0 else j + 2
            continue
        if c in "\"'":                                   # string literal
            q = c
            i += 1
            while i < n and text[i] != q:
                i += 2 if text[i] == "\\" else 1
            i += 1
            out.append('""')
            prev_sig = '"'
            continue
        if c == "/" and prev_sig in ":(!=,&|?{[;" and nxt not in "/*":   # regex literal
            i += 1
            while i < n and text[i] != "/":
                i += 2 if text[i] == "\\" else 1
            i += 1
            while i < n and text[i].isalpha():           # flags
                i += 1
            out.append("R")
            prev_sig = "R"
            continue
        out.append(c)
        if not c.isspace():
            prev_sig = c
        i += 1
    return "".join(out)


print("\nFiles")
for rel in [
    "metadata.json",
    "contents/config/main.xml",
    "contents/config/config.qml",
    "contents/code/truetime.js",
    "contents/ui/main.qml",
    "contents/ui/CompactRepresentation.qml",
    "contents/ui/FullRepresentation.qml",
    "contents/ui/configGeneral.qml",
]:
    check((PKG / rel).is_file(), f"exists: {rel}")

print("\nmetadata.json")
meta = json.loads((PKG / "metadata.json").read_text())
check(meta.get("KPackageStructure") == "Plasma/Applet", "KPackageStructure is Plasma/Applet")
check(meta["KPlugin"]["Id"] == PKG.name, f"KPlugin.Id matches folder name ({PKG.name})")
check(meta.get("X-Plasma-API-Minimum-Version", "").startswith("6"), "targets the Plasma 6 API")

print("\nconfig schema <-> QML")
tree = ET.parse(PKG / "contents" / "config" / "main.xml")
ns = {"k": "http://www.kde.org/standards/kcfg/1.0"}
entries = {e.get("name"): e.get("type") for e in tree.getroot().iterfind(".//k:entry", ns)}
check(len(entries) > 0, f"main.xml parses; entries: {', '.join(sorted(entries))}")

used = set()
for f in UI.glob("*.qml"):
    used |= set(re.findall(r"Plasmoid\.configuration\.(\w+)", f.read_text()))
check(used <= set(entries), f"every Plasmoid.configuration.* key is in main.xml (used: {', '.join(sorted(used))})")

cfg_src = (UI / "configGeneral.qml").read_text()
declared = set(re.findall(r"property\s+\w+\s+cfg_(\w+?)(?:Default)?\s*:", cfg_src))
declared_defaults = set(re.findall(r"property\s+\w+\s+cfg_(\w+)Default\s*:", cfg_src))
check(declared == set(entries), "configGeneral.qml declares a cfg_ property for every entry (and no extras)")
check(declared_defaults == set(entries), "configGeneral.qml declares a cfg_...Default for every entry")

type_map = {"Int": "int", "Bool": "bool", "Double": "double", "String": "string"}
mismatch = []
for name, t in entries.items():
    m = re.search(rf"property\s+(\w+)\s+cfg_{name}\s*:", cfg_src)
    if not m or m.group(1) != type_map[t]:
        mismatch.append(name)
check(not mismatch, "cfg_ property types match the schema types" + (f" (mismatch: {mismatch})" if mismatch else ""))

print("\nQML structure")
for f in sorted(UI.glob("*.qml")) + [PKG / "contents" / "config" / "config.qml"]:
    text = strip_qml_noise(f.read_text())
    for a, b in ("{}", "()", "[]"):
        check(text.count(a) == text.count(b), f"{f.name}: balanced {a}{b} ({text.count(a)})")
    check(re.search(r"^import QtQuick\b", text, re.M) is not None, f"{f.name}: imports QtQuick")

main = (UI / "main.qml").read_text()
check('import "../code/truetime.js" as TrueTime' in main, "main.qml imports the JS library by relative path")
check(re.search(r"^PlasmoidItem\s*\{", main, re.M) is not None, "main.qml root is PlasmoidItem (Plasma 6)")
for comp in ("CompactRepresentation", "FullRepresentation"):
    check((UI / f"{comp}.qml").is_file() and f"{comp} {{" in main, f"main.qml instantiates {comp}")

print("\nJS library")
js = (PKG / "contents" / "code" / "truetime.js").read_text()
check(js.lstrip().startswith(".pragma library"), "truetime.js starts with .pragma library")
for fn in ("computeState", "findCycle", "nextEvent", "solarDay"):
    check(re.search(rf"^function {fn}\(", js, re.M) is not None, f"truetime.js defines {fn}()")
for name in re.findall(r"TrueTime\.(\w+)", main):
    check(re.search(rf"^function {name}\(", js, re.M) is not None, f"main.qml calls TrueTime.{name}() which exists")

print(f"\n{ok_count} checks passed, {len(errors)} failed")
sys.exit(1 if errors else 0)
