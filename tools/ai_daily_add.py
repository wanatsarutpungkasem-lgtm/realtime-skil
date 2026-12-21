#!/usr/bin/env python3
"""Validate one AI daily entry and add it to dist/ai-daily/data/.

Usage:  python3 tools/ai_daily_add.py /path/to/entry.json [--check]

The entry is written to dist/ai-daily/data/<date>.json and data/index.json is
rebuilt from the files in that folder. With --check nothing is written.
Exit code 1 means the entry was refused; the reasons are printed.

Words that must never reach the public site can be given at run time in the
AI_DAILY_FORBID environment variable, separated by "|". They are not stored
in this repository.
"""
import json
import os
import re
import sys
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "dist" / "ai-daily" / "data"
# The site is public. Forbidden words come from the environment, never from this file.
FORBID = [w.strip() for w in os.environ.get("AI_DAILY_FORBID", "").split("|") if w.strip()]
TRUST = {"high", "mid", "low"}
STATUS = {"confirmed", "rumor", "opinion"}
KIND = {"official", "opinion"}
errors = []


def err(msg):
    errors.append(msg)


def text(obj, key, where, required=True, limit=6000):
    val = obj.get(key) if isinstance(obj, dict) else None
    if val is None or val == "":
        if required:
            err(f"{where}.{key}: ต้องมีข้อความ")
        return
    if not isinstance(val, str):
        err(f"{where}.{key}: ต้องเป็นข้อความ")
    elif len(val) > limit:
        err(f"{where}.{key}: ยาวเกิน {limit} ตัวอักษร")


def url(obj, where, required=True):
    if not isinstance(obj, dict):
        if required:
            err(f"{where}: ต้องเป็น object ที่มี title และ url")
        return
    text(obj, "title" if "title" in obj or "name" not in obj else "name", where, limit=300)
    val = obj.get("url")
    if not val:
        if required:
            err(f"{where}.url: ต้องมีลิงก์")
        return
    parsed = urlparse(val) if isinstance(val, str) else None
    if not parsed or parsed.scheme != "https" or "." not in (parsed.hostname or ""):
        err(f"{where}.url: ต้องเป็นลิงก์ https เต็ม ({val!r})")
    elif parsed.path in ("", "/") and not parsed.query:
        err(f"{where}.url: ต้องเป็นลิงก์ตรงถึงหน้าเนื้อหา ไม่ใช่หน้าแรกของเว็บ ({val})")


def items(obj, key, where, minimum=0):
    val = obj.get(key, [])
    if not isinstance(val, list):
        err(f"{where}.{key}: ต้องเป็นรายการ (array)")
        return []
    if len(val) < minimum:
        err(f"{where}.{key}: ต้องมีอย่างน้อย {minimum} รายการ")
    return val


def validate(e):
    if not isinstance(e, dict):
        err("ไฟล์ต้องเป็น JSON object")
        return
    if e.get("schemaVersion") != 1:
        err("schemaVersion ต้องเป็น 1")
    d = e.get("date", "")
    if not isinstance(d, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", d):
        err("date ต้องเป็น YYYY-MM-DD (ค.ศ.)")
    else:
        try:
            date.fromisoformat(d)
        except ValueError:
            err(f"date ไม่ใช่วันที่จริง: {d}")
    text(e, "topic", "entry", limit=140)
    text(e, "lead", "entry", limit=900)
    for i, t in enumerate(items(e, "techniques", "entry", 1)):
        w = f"techniques[{i}]"
        text(t, "title", w, limit=200)
        text(t, "body", w)
        for j, s in enumerate(items(t, "steps", w)):
            if not isinstance(s, str) or not s.strip():
                err(f"{w}.steps[{j}]: ต้องเป็นข้อความ")
        url(t.get("ref"), f"{w}.ref")
        if isinstance(t.get("ref"), dict) and t["ref"].get("kind") not in KIND:
            err(f"{w}.ref.kind: ต้องเป็น official หรือ opinion")
    for i, t in enumerate(items(e, "templates", "entry", 1)):
        w = f"templates[{i}]"
        text(t, "title", w, required=False, limit=200)
        text(t, "prompt", w)
        url(t.get("from"), f"{w}.from", required=False)
    ba = e.get("beforeAfter")
    if ba is not None:
        text(ba, "before", "beforeAfter")
        text(ba, "after", "beforeAfter")
    for i, o in enumerate(items(e, "outlets", "entry")):
        w = f"outlets[{i}]"
        url(o, w)
        for k in ("type", "who", "reason"):
            text(o, k, w, limit=400)
        text(o, "caution", w, required=False, limit=400)
        if o.get("trust") not in TRUST:
            err(f"{w}.trust: ต้องเป็น high, mid หรือ low")
    for i, n in enumerate(items(e, "news", "entry")):
        w = f"news[{i}]"
        text(n, "title", w, limit=240)
        text(n, "by", w, limit=200)
        text(n, "summary", w, limit=1500)
        text(n, "published", w, required=False, limit=60)
        if n.get("status") not in STATUS:
            err(f"{w}.status: ต้องเป็น confirmed, rumor หรือ opinion")
        url(n.get("source"), f"{w}.source")
        if n.get("status") == "confirmed":
            url(n.get("verifiedBy"), f"{w}.verifiedBy")
        else:
            url(n.get("verifiedBy"), f"{w}.verifiedBy", required=False)
    for i, t in enumerate(items(e, "takeaways", "entry")):
        if not isinstance(t, str) or not t.strip():
            err(f"takeaways[{i}]: ต้องเป็นข้อความ")
    for i, r in enumerate(items(e, "rejected", "entry")):
        text(r, "name", f"rejected[{i}]", limit=200)
        text(r, "reason", f"rejected[{i}]", limit=400)
    for i, s in enumerate(items(e, "sources", "entry", 1)):
        w = f"sources[{i}]"
        url(s, w)
        for k in ("author", "published", "type", "why", "usedFor"):
            text(s, k, w, required=False, limit=400)
    blob = json.dumps(e, ensure_ascii=False)
    hits = sum(1 for word in FORBID if word.lower() in blob.lower())
    if hits:
        err(f"พบคำที่ห้ามขึ้นเว็บสาธารณะ {hits} คำ (ดูรายการใน AI_DAILY_FORBID)")
    if re.search(r"<\s*(script|style|iframe|img)\b", blob, re.I):
        err("พบแท็ก HTML ในข้อความ ให้ใช้ข้อความล้วนเท่านั้น")


def rebuild_index():
    entries = []
    for f in sorted(DATA.glob("????-??-??.json"), reverse=True):
        d = json.loads(f.read_text(encoding="utf-8"))
        entries.append({"date": d["date"], "topic": d["topic"]})
    (DATA / "index.json").write_text(
        json.dumps({"schemaVersion": 1, "entries": entries}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return len(entries)


def main():
    args = [a for a in sys.argv[1:] if a != "--check"]
    check = "--check" in sys.argv[1:]
    if len(args) != 1:
        print(__doc__)
        return 2
    try:
        entry = json.loads(Path(args[0]).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        print(f"อ่านไฟล์ไม่ได้: {exc}")
        return 1
    validate(entry)
    if errors:
        print("ไม่ผ่านการตรวจ:")
        for e in errors:
            print(" -", e)
        return 1
    if check:
        print("ผ่านการตรวจ (ยังไม่ได้เขียนไฟล์)")
        return 0
    DATA.mkdir(parents=True, exist_ok=True)
    out = DATA / f"{entry['date']}.json"
    existed = out.exists()
    out.write_text(json.dumps(entry, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    count = rebuild_index()
    print(f"{'แทนที่' if existed else 'เพิ่ม'} {out.relative_to(ROOT)} แล้ว · index มี {count} วัน")
    return 0


if __name__ == "__main__":
    sys.exit(main())
