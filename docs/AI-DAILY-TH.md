# หน้า AI & Prompt รายวัน

หน้าเว็บ: `dist/ai-daily/index.html` (เมนู "AI & Prompt" บนหน้าแรก)
ข้อมูล: `dist/ai-daily/data/YYYY-MM-DD.json` วันละ 1 ไฟล์ และ `dist/ai-daily/data/index.json` (สร้างอัตโนมัติ)

หน้านี้แยกจากฟีดบทความ 4 หมวด ตัวซิงก์ Apps Script ไม่ได้ใช้ไฟล์ในโฟลเดอร์ `dist/ai-daily/`
ห้ามแก้ `dist/articles.json` และ `dist/article-data/` จากงานนี้

## เพิ่มรายการของวัน

1. เขียนไฟล์ JSON ตามโครงด้านล่าง เก็บไว้นอก repo เช่น `/tmp/entry.json`
2. รัน `python3 tools/ai_daily_add.py /tmp/entry.json`
   - ตรวจโครงข้อมูลและลิงก์ (ต้องเป็น https และเป็นลิงก์ตรงถึงหน้าเนื้อหา)
   - ผ่านแล้วจึงเขียนไฟล์ของวันนั้นและสร้าง `index.json` ใหม่ ถ้าไม่ผ่านจะบอกเหตุผลและไม่เขียนอะไร
   - ใส่ `--check` ต่อท้ายเพื่อตรวจอย่างเดียว
   - ถ้ามีคำที่ห้ามขึ้นเว็บ ให้ส่งผ่านตัวแปร `AI_DAILY_FORBID` คั่นด้วย `|` ตอนรัน ห้ามเขียนคำเหล่านั้นลงไฟล์ใน repo นี้
3. commit เฉพาะ `dist/ai-daily/data/` แล้ว push เข้า `main` เว็บจะ deploy เอง

วันเดียวกันรันซ้ำได้ ไฟล์ของวันนั้นจะถูกแทนที่

## โครง JSON (schemaVersion 1)

ทุกช่องเป็นข้อความล้วน ไม่ใส่ HTML หน้าเว็บแสดงเป็นตัวอักษรตามที่เขียน ขึ้นบรรทัดใหม่ใช้ `\n`

```json
{
  "schemaVersion": 1,
  "date": "2026-12-22",
  "topic": "หัวข้อเทคนิคของวันนี้ แบบสั้น",
  "lead": "คำตอบฟันธง 1-3 บรรทัด",
  "techniques": [
    {
      "title": "ชื่อเทคนิค",
      "body": "คำอธิบาย",
      "steps": ["ขั้นที่ 1", "ขั้นที่ 2"],
      "ref": {"title": "ชื่อหน้า", "url": "https://...", "kind": "official", "published": "วันที่เผยแพร่"}
    }
  ],
  "templates": [
    {"title": "ชื่อเทมเพลต", "prompt": "ข้อความ prompt", "from": {"title": "ชื่อหน้า", "url": "https://..."}}
  ],
  "beforeAfter": {"before": "prompt แบบหลวม", "after": "prompt แบบองค์ประกอบครบ"},
  "outlets": [
    {"name": "ชื่อแหล่ง", "url": "https://...", "type": "ประเภทแหล่ง", "who": "เป็นใคร",
     "trust": "high", "reason": "เหตุผล 1 บรรทัด", "caution": "ข้อควรระวัง"}
  ],
  "news": [
    {"title": "หัวข้อข่าว", "by": "ใครรายงาน", "published": "วันที่เผยแพร่", "status": "confirmed",
     "summary": "สรุปด้วยคำของตัวเอง",
     "source": {"title": "ที่มา", "url": "https://..."},
     "verifiedBy": {"title": "ต้นทางที่ใช้ยืนยัน", "url": "https://..."}}
  ],
  "takeaways": ["นำไปใช้อย่างไร"],
  "rejected": [{"name": "แหล่งที่ไม่ผ่าน", "reason": "เหตุผล"}],
  "sources": [
    {"title": "ชื่อหน้า", "url": "https://...", "author": "ผู้เขียนหรือหน่วยงาน", "published": "วันที่เผยแพร่",
     "type": "ทางการ", "why": "น่าเชื่อถือเพราะอะไร", "usedFor": "ใช้อ้างเรื่องอะไร"}
  ]
}
```

ค่าที่กำหนดไว้:
- `ref.kind`: `official` (คำแนะนำทางการ) หรือ `opinion` (ความเห็นผู้เขียน)
- `outlets[].trust`: `high`, `mid`, `low`
- `news[].status`: `confirmed` (ต้องมี `verifiedBy`), `rumor`, `opinion`
- ต้องมี `techniques`, `templates`, `sources` อย่างน้อยอย่างละ 1 รายการ ส่วน `news` เป็นรายการว่างได้ถ้าวันนั้นไม่มีข่าวที่ผ่านเกณฑ์

## ข้อห้ามสำหรับเนื้อหา

เว็บนี้เปิดสาธารณะ ห้ามใส่ชื่อบุคคล ชื่อที่ทำงาน ชื่อลูกค้า หรือข้อมูลภายในใด ๆ ลงในรายการ
