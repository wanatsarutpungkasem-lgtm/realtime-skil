# ซิงก์บทความ 4 หมวดจาก Google Drive ด้วย GitHub Actions (แทน Apps Script)

ระบบนี้แทนที่ Google Apps Script เดิมด้วย **GitHub Actions** (ฟรี 0 บาทบน Public Repo, ทำงาน 24 ชม. แม้ปิดเครื่อง, และใช้ `GITHUB_TOKEN` อัตโนมัติของ GitHub ที่ไม่หมดอายุทุก 30 วัน)

- ไฟล์สคริปต์: `tools/sync_drive_articles.py`
- ไฟล์ตั้งเวลา: `.github/workflows/sync-drive.yml` (รันอัตโนมัติเวลา **11:30 น.** และ **19:30 น.** เวลาไทย ทุกวัน และกดรันเองได้ทุกเมื่อ)
- ตัดข้อมูลภาพ base64 ขนาดใหญ่และข้อความ Audit ภายในออกอัตโนมัติก่อนขึ้นเว็บ
- ห้ามเก็บคีย์หรือรหัสโฟลเดอร์ส่วนตัวไว้ในโค้ดสาธารณะ ให้เก็บผ่าน **GitHub Secrets** เท่านั้น

---

## ขั้นตอนตั้งค่าครั้งเดียว (ประมาณ 5 นาที, ฟรี 0 บาท)

### ขั้นที่ 1: สร้าง Google Service Account (ไม่ต้องผูกบัตรเครดิต)
1. เข้า https://console.cloud.google.com/ ด้วยบัญชี Google ที่เก็บโฟลเดอร์ Drive
2. สร้าง Project ใหม่ (เช่น `chob-pai-rueai-sync`)
3. ไปที่ **APIs & Services → Library** ค้นหา **Google Drive API** แล้วกด **Enable**
4. ไปที่ **IAM & Admin → Service Accounts → Create Service Account**
   - ตั้งชื่อ เช่น `drive-reader` → กด **Done** (ไม่ต้องกำหนด Role เพิ่ม)
5. คลิกเข้า Service Account ที่เพิ่งสร้าง → แท็บ **Keys → Add Key → Create new key → JSON** (จะได้ไฟล์ `.json` ดาวน์โหลดลงเครื่อง และคัดลอกอีเมลของ Service Account เช่น `drive-reader@....iam.gserviceaccount.com`)

### ขั้นที่ 2: แชร์ 4 โฟลเดอร์ใน Google Drive ให้สิทธิ์ "อ่านอย่างเดียว (Viewer)"
เปิด Google Drive แล้วกด **Share (แชร์)** โฟลเดอร์ทั้ง 4 หมวดให้ **อีเมลของ Service Account** โดยตั้งสิทธิ์เป็น **Viewer (ผู้มีสิทธิ์อ่าน)** เท่านั้น:
- หมวด IT น่ารู้
- หมวดโลกของ Apple
- หมวดดูแลตัวเอง (Skincare)
- หมวดแบรนด์ไทย

### ขั้นที่ 3: เพิ่ม 2 Secrets ใน GitHub
ไปที่ **Settings → Secrets and variables → Actions → New repository secret** ของ repo `wanatsarutpungkasem-lgtm/realtime-skil` แล้วเพิ่ม 2 ค่า:

1. **`GOOGLE_SERVICE_ACCOUNT_JSON`**
   - วางเนื้อหาทั้งหมดจากไฟล์ `.json` ที่ดาวน์โหลดในขั้นที่ 1
2. **`DRIVE_FOLDERS_JSON`**
   - วาง JSON จับคู่ 4 หมวดกับ Folder ID (ดู ID จากท้าย URL ตอนเปิดแต่ละโฟลเดอร์ใน Drive) เช่น:
   ```json
   {
     "it": "<FOLDER_ID_IT>",
     "apple": "<FOLDER_ID_APPLE>",
     "skin": "<FOLDER_ID_SKIN>",
     "style": "<FOLDER_ID_STYLE>"
   }
   ```
3. *(ทางเลือก)* **`AI_FORBID_WORDS`**: คำต้องห้ามที่ไม่อยากให้หลุดขึ้นเว็บสาธารณะ คั่นด้วย `|`

### ขั้นที่ 4: ทดสอบรันครั้งแรก
1. ไปที่แท็บ **Actions → Sync Google Drive Articles → Run workflow**
2. รอประมาณ 1–2 นาที ระบบจะดึงบทความใหม่ทั้งหมดลง `dist/articles.json` + `dist/article-data/` และอัปเดตหน้าเว็บ GitHub Pages ให้ทันที
3. เมื่อเห็นทำงานสำเร็จแล้ว สามารถไปปิด Trigger ใน Google Apps Script เดิมเพื่อไม่ให้ซิงก์ซ้ำซ้อนครับ
