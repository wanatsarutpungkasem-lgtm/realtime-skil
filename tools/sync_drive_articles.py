#!/usr/bin/env python3
"""Sync Google Docs from 4 Drive folders into dist/articles.json & dist/article-data/.

Designed for unattended GitHub Actions execution (no expiring GitHub PAT needed):
- Reads GOOGLE_SERVICE_ACCOUNT_JSON (read-only Drive API credentials)
- Reads DRIVE_FOLDERS_JSON: {"it":"...","apple":"...","skin":"...","style":"..."}
- Optional AI_FORBID_WORDS: pipe-separated private terms that must never reach public site
- Preserves existing article IDs and skips re-exporting unchanged docs
- Automatically strips embedded base64 images and internal AI audit/metadata notes
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
ARTICLES_JSON = DIST / "articles.json"
ARTICLE_DATA_DIR = DIST / "article-data"

CATEGORIES = ("it", "apple", "skin", "style")
DEFAULT_AUTHOR = "ดูแลเว็บไซต์โดย Wanatsarut · อ้ายโอห์ม แฟนเชลซี"
MAX_PER_CATEGORY = int(os.environ.get("SYNC_MAX_PER_CATEGORY", "120"))
PREVIEW_LEN = 220

DRIVE_API = "https://www.googleapis.com/drive/v3"
DRIVE_SCOPE = ["https://www.googleapis.com/auth/drive.readonly"]

BLOCKED_SOURCE_HOSTS = {
    "drive.google.com",
    "docs.google.com",
    "script.google.com",
    "lh3.googleusercontent.com",
    "lh4.googleusercontent.com",
    "lh5.googleusercontent.com",
    "lh6.googleusercontent.com",
}

AUDIT_SECTION_RE = re.compile(
    r"^(?:#{1,6}\s*)?(?:\*\*)?(?:\d+\\?\.\s*)?"
    r"(?:ข้อมูลภาพประกอบทางวิทยาศาสตร์และแหล่งอ้างอิงที่ตรวจสอบสิทธิ์แล้ว|"
    r"หมายเหตุภาพประกอบและลิขสิทธิ์|หมายเหตุการตรวจสอบลิขสิทธิ์ภาพ|"
    r"บันทึกการตรวจสอบสิทธิ์ภาพประกอบ|Image Attribution Note|Copyright Audit)",
    re.IGNORECASE,
)

AUDIT_LINE_RE = re.compile(
    r"(?:Asset\s*IDD?\s*:|watermarked_img_|User-owned AI Concept Illustration|"
    r"สร้างโดยระบบ\s*AI\s*ในบทสนทนานี้|"
    r"งดเว้นการนำภาพถ่ายผลิตภัณฑ์หรือภาพข่าวจากสำนักข่าวภายนอก|"
    r"เอกสารฉบับนี้ไม่แนบภาพถ่ายสินค้าจากเว็บไซต์แบรนด์|"
    r"หมายเหตุการตรวจสอบลิขสิทธิ์ภาพ|Copyright Audit|"
    r"งดการแทรกไฟล์ภาพโดยตรงในระบบอัตโนมัติ)",
    re.IGNORECASE,
)

MD_LINK_RE = re.compile(r"\[([^\]]+)\]\((https://[^)\s]+)\)")
BARE_URL_RE = re.compile(r"https://[^\s<>)\"']+")
BASE64_REF_RE = re.compile(r"^\[[^\]]+\]:\s*<?data:image/[^>]+>?\s*$", re.IGNORECASE)
INLINE_IMG_RE = re.compile(r"!\[[^\]]*\](?:\([^)]*\)|\[[^\]]*\])")
TABLE_SEP_RE = re.compile(r"^\\?\|?(?:\s*:?-{2,}:?\s*\\?\|)+\s*:?-{2,}:?\s*\\?\|?$")

MOJIBAKE_MARKERS = ("à¸", "à¹")
REPAIR_MARKERS = (
    "Asset IDD",
    "watermarked_img_",
    "Copyright Audit",
    "หมายเหตุการตรวจสอบลิขสิทธิ์ภาพ",
    "data:image/",
    "|---|",
    "\\|---\\|",
)


def clean_url(raw: str) -> str | None:
    url = raw.rstrip(".,;:!?)\"'")
    try:
        parsed = urlparse(url)
    except ValueError:
        return None
    if parsed.scheme != "https" or not parsed.hostname or "." not in parsed.hostname:
        return None
    if parsed.hostname.lower() in BLOCKED_SOURCE_HOSTS:
        return None
    return url


def extract_sources(raw_markdown: str) -> list[str]:
    seen: set[str] = set()
    urls: list[str] = []
    # Keep only lines before trailing internal audit sections and skip base64 image blobs
    kept_lines: list[str] = []
    for raw_line in raw_markdown.splitlines():
        if "data:image/" in raw_line:
            continue
        stripped = re.sub(r"^#{1,6}\s+", "", raw_line.strip())
        if AUDIT_SECTION_RE.match(stripped):
            break
        if AUDIT_LINE_RE.search(raw_line):
            continue
        kept_lines.append(raw_line)
    cleaned = "\n".join(kept_lines)
    for match in MD_LINK_RE.finditer(cleaned):
        u = clean_url(match.group(2))
        if u and u not in seen:
            seen.add(u)
            urls.append(u)
    for match in BARE_URL_RE.finditer(cleaned):
        u = clean_url(match.group(0))
        if u and u not in seen:
            seen.add(u)
            urls.append(u)
    return urls


def strip_markdown_inline(text: str) -> str:
    text = INLINE_IMG_RE.sub("", text)
    text = MD_LINK_RE.sub(r"\1", text)
    text = re.sub(r"\\([.\-!*#()\[\]_|])", r"\1", text)
    text = re.sub(r"\*\*([^*]+)\*\*", r"\1", text)
    text = re.sub(r"\*([^*\n]+)\*", r"\1", text)
    text = re.sub(r"`([^`]+)`", r"\1", text)
    return text


def clean_document_body(raw_markdown: str) -> str:
    """Convert exported Google Docs Markdown/text into clean plain-text paragraphs."""
    paragraphs: list[str] = []
    current_lines: list[str] = []

    def flush() -> None:
        if current_lines:
            joined = "\n".join(current_lines).strip()
            if joined:
                paragraphs.append(joined)
            current_lines.clear()

    for raw_line in raw_markdown.splitlines():
        line = raw_line.strip()
        if not line:
            flush()
            continue
        if BASE64_REF_RE.match(line) or "data:image/" in line:
            continue
        if TABLE_SEP_RE.match(line):
            continue

        # Clean broken pipe prefixes left by Google Docs single-cell callout tables (escaped or raw)
        line = re.sub(r"^\\?\|-+\\?\|\s*", "", line)
        if line.startswith("|") and line.endswith("|"):
            cells = [strip_markdown_inline(c.strip()) for c in line.strip("|").split("|")]
            cells = [c for c in cells if c and not re.fullmatch(r":?-{2,}:?", c)]
            if not cells:
                continue
            line = " · ".join(cells)
        else:
            line = re.sub(r"^#{1,6}\s+", "", line)
            line = re.sub(r"^\*\s+", "• ", line)
            line = strip_markdown_inline(line)

        line = re.sub(r"\s+", " ", line).strip()
        if not line:
            continue

        # Stop when reaching internal trailing AI copyright/image-audit sections
        if AUDIT_SECTION_RE.match(line):
            flush()
            break

        # Skip individual leaked AI internal/audit metadata lines
        if AUDIT_LINE_RE.search(line):
            continue
        if line.startswith("ภาพประกอบ (ไม่ใช่ภาพสินค้าจริง):"):
            continue
        if re.fullmatch(r"[-–—=_|]+", line):
            continue

        current_lines.append(line)

    flush()
    return "\n\n".join(paragraphs).strip()


def make_article_id(category: str, file_id: str) -> str:
    return hashlib.sha256(f"{category}:{file_id}".encode("utf-8")).hexdigest()[:20]


def load_existing_index() -> tuple[dict[tuple[str, str], dict], dict[str, dict]]:
    by_key: dict[tuple[str, str], dict] = {}
    by_id: dict[str, dict] = {}
    if not ARTICLES_JSON.exists():
        return by_key, by_id
    try:
        data = json.loads(ARTICLES_JSON.read_text(encoding="utf-8"))
        for item in data.get("articles", []):
            if not isinstance(item, dict) or not item.get("id"):
                continue
            by_id[item["id"]] = item
            key = (str(item.get("category", "")), str(item.get("title", "")).strip())
            by_key[key] = item
    except (OSError, ValueError):
        pass
    return by_key, by_id


def contains_forbidden(text: str, forbidden: list[str]) -> bool:
    if not forbidden:
        return False
    low = text.lower()
    return any(word.lower() in low for word in forbidden)


def get_drive_session(service_account_json: str):
    import requests
    from google.auth.transport.requests import Request
    from google.oauth2 import service_account

    info = json.loads(service_account_json)
    creds = service_account.Credentials.from_service_account_info(info, scopes=DRIVE_SCOPE)
    creds.refresh(Request())
    session = requests.Session()
    session.headers.update({"Authorization": f"Bearer {creds.token}"})
    return session


def list_folder_docs(session, folder_id: str, limit: int) -> list[dict]:
    docs: list[dict] = []
    page_token: str | None = None
    query = (
        f"'{folder_id}' in parents and "
        "mimeType = 'application/vnd.google-apps.document' and trashed = false"
    )
    while len(docs) < limit:
        params = {
            "q": query,
            "fields": "nextPageToken, files(id, name, modifiedTime)",
            "orderBy": "modifiedTime desc",
            "pageSize": min(100, limit - len(docs)),
            "supportsAllDrives": "true",
            "includeItemsFromAllDrives": "true",
        }
        if page_token:
            params["pageToken"] = page_token
        resp = session.get(f"{DRIVE_API}/files", params=params, timeout=30)
        resp.raise_for_status()
        payload = resp.json()
        docs.extend(payload.get("files", []))
        page_token = payload.get("nextPageToken")
        if not page_token:
            break
    return docs[:limit]


def export_doc_markdown(session, file_id: str) -> str:
    # Try text/markdown first so embedded hyperlinks are preserved; fall back to text/plain.
    # Always decode raw bytes as UTF-8 explicitly: requests defaults text/* without charset to latin-1!
    import requests

    last_err: Exception | None = None
    for mime, timeout_s in (("text/markdown", 25), ("text/markdown", 45), ("text/plain", 30), ("text/plain", 45)):
        try:
            resp = session.get(
                f"{DRIVE_API}/files/{file_id}/export",
                params={"mimeType": mime},
                timeout=timeout_s,
            )
            if resp.status_code == 200 and resp.content:
                text = resp.content.decode("utf-8-sig", errors="replace")
                if text.strip():
                    return text
            if resp.status_code in (429, 500, 502, 503, 504):
                time.sleep(2)
                continue
            # 403 exportSizeLimitExceeded -> fall through to text/plain
            if mime == "text/markdown" and resp.status_code == 403:
                continue
            resp.raise_for_status()
        except requests.RequestException as exc:
            last_err = exc
            time.sleep(2)
            continue
    if last_err is not None:
        raise last_err
    return ""


def text_needs_repair(text: str) -> bool:
    if not text:
        return True
    if any(m in text for m in MOJIBAKE_MARKERS):
        return True
    low = text.lower()
    return any(m.lower() in low for m in REPAIR_MARKERS)


def existing_is_clean(existing: dict, detail_path: Path) -> bool:
    if os.environ.get("FORCE_REEXPORT", "").strip().lower() in ("1", "true", "yes"):
        return False
    if not detail_path.exists():
        return False
    if text_needs_repair(str(existing.get("body", ""))):
        return False
    try:
        detail = json.loads(detail_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    return not text_needs_repair(str(detail.get("body", "")))


def sync_live() -> int:
    sa_raw = os.environ.get("GOOGLE_SERVICE_ACCOUNT_JSON", "").strip()
    folders_raw = os.environ.get("DRIVE_FOLDERS_JSON", "").strip()
    if not sa_raw or not folders_raw:
        print(
            "ยังไม่พบ GitHub Secrets (GOOGLE_SERVICE_ACCOUNT_JSON หรือ DRIVE_FOLDERS_JSON) "
            "— ดูวิธีตั้งค่าใน docs/DRIVE-SYNC-TH.md",
            file=sys.stderr,
        )
        return 2

    folders = json.loads(folders_raw)
    missing = [cat for cat in CATEGORIES if not str(folders.get(cat, "")).strip()]
    if missing:
        print(f"DRIVE_FOLDERS_JSON ขาดหมวด: {', '.join(missing)}", file=sys.stderr)
        return 2

    forbidden = [w.strip() for w in os.environ.get("AI_FORBID_WORDS", "").split("|") if w.strip()]
    existing_by_key, existing_by_id = load_existing_index()
    session = get_drive_session(sa_raw)

    ARTICLE_DATA_DIR.mkdir(parents=True, exist_ok=True)
    articles_summary: list[dict] = []
    valid_ids: set[str] = set()
    exported_count = 0
    reused_count = 0
    skipped_count = 0

    for category in CATEGORIES:
        folder_id = str(folders[category]).strip()
        docs = list_folder_docs(session, folder_id, MAX_PER_CATEGORY)
        print(f"[{category}] พบเอกสารใน Drive {len(docs)} เรื่อง")

        for doc in docs:
            file_id = doc["id"]
            title = str(doc.get("name", "")).strip()
            updated_at = str(doc.get("modifiedTime", "")).strip()
            if not title or not updated_at:
                continue

            # Preserve existing ID if already synced with same (category, title)
            existing = existing_by_key.get((category, title))
            art_id = existing["id"] if existing and re.fullmatch(r"[a-f0-9]{20}", existing["id"]) else make_article_id(category, file_id)
            if art_id in valid_ids:
                art_id = make_article_id(category, f"{file_id}:{updated_at}")

            detail_path = ARTICLE_DATA_DIR / f"{art_id}.json"
            if existing and existing.get("updatedAt") == updated_at and existing_is_clean(existing, detail_path):
                reused_count += 1
                valid_ids.add(art_id)
                articles_summary.append({
                    "id": art_id,
                    "title": title,
                    "category": category,
                    "updatedAt": updated_at,
                    "author": existing.get("author", DEFAULT_AUTHOR),
                    "reviewStatus": existing.get("reviewStatus", "unverified"),
                    "body": existing.get("body", "")[:PREVIEW_LEN],
                    "sources": existing.get("sources", []),
                    "contentPath": f"article-data/{art_id}.json",
                })
                continue

            raw_md = export_doc_markdown(session, file_id)
            body = clean_document_body(raw_md)
            sources = extract_sources(raw_md)
            if not body:
                skipped_count += 1
                continue
            if contains_forbidden(title + "\n" + body, forbidden):
                print(f"[{category}] ข้าม 1 เอกสารเนื่องจากพบคำใน AI_FORBID_WORDS")
                skipped_count += 1
                continue

            full_record = {
                "id": art_id,
                "title": title,
                "category": category,
                "updatedAt": updated_at,
                "author": DEFAULT_AUTHOR,
                "reviewStatus": "unverified",
                "body": body,
                "sources": sources,
            }
            detail_path.write_text(json.dumps(full_record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            exported_count += 1
            valid_ids.add(art_id)
            articles_summary.append({
                "id": art_id,
                "title": title,
                "category": category,
                "updatedAt": updated_at,
                "author": DEFAULT_AUTHOR,
                "reviewStatus": "unverified",
                "body": body[:PREVIEW_LEN],
                "sources": sources,
                "contentPath": f"article-data/{art_id}.json",
            })

    if not articles_summary:
        print("ไม่พบเอกสารที่ซิงก์ได้เลย — ยกเลิกการเขียนทับ articles.json เพื่อความปลอดภัย", file=sys.stderr)
        return 1

    # Preserve older synced articles from existing articles.json if Drive query didn't return them?
    # Keep only valid synced articles sorted newest first, and clean orphan article-data JSONs.
    articles_summary.sort(key=lambda x: x["updatedAt"], reverse=True)
    ARTICLES_JSON.write_text(
        json.dumps({"schemaVersion": 2, "articles": articles_summary}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    removed = 0
    for old_file in ARTICLE_DATA_DIR.glob("*.json"):
        if old_file.stem not in valid_ids:
            old_file.unlink()
            removed += 1

    print(
        f"ซิงก์สำเร็จ: รวม {len(articles_summary)} เรื่อง "
        f"(ใหม่/อัปเดต {exported_count}, ใช้ของเดิม {reused_count}, ข้าม {skipped_count}, ลบไฟล์เก่า {removed})"
    )
    return 0


def test_local_markdown(folder: Path) -> int:
    """Offline self-test against exported .md files to verify cleaning & URL extraction."""
    files = sorted(folder.glob("*.md"))
    if not files:
        print(f"No .md files found in {folder}", file=sys.stderr)
        return 1
    for path in files:
        raw = path.read_text(encoding="utf-8")
        body = clean_document_body(raw)
        sources = extract_sources(raw)
        leaks = [
            term
            for term in ("Asset IDD", "watermarked_img_", "Copyright Audit", "data:image/", "|---|")
            if term.lower() in body.lower()
        ]
        print(f"=== {path.name} ===")
        print(f"  raw={len(raw)} chars -> clean={len(body)} chars | sources={len(sources)} | leaks={leaks}")
        print(f"  preview: {body[:180].replace(chr(10), ' / ')}")
        if leaks:
            print(f"  FAIL: leaked {leaks}", file=sys.stderr)
            return 1
    print("ALL LOCAL CLEANING CHECKS PASSED")
    return 0


def main() -> int:
    if len(sys.argv) == 3 and sys.argv[1] == "--test-local":
        return test_local_markdown(Path(sys.argv[2]))
    return sync_live()


if __name__ == "__main__":
    sys.exit(main())
