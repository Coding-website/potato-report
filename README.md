# Potato Report (RCT)

เว็บส่งยอดประจำวันเข้าไลน์ 2 กลุ่ม แนบรูปให้ AI อ่านได้ มีหลังบ้านและกราฟแท่งเทียนรายเดือน

- `index.html` หน้าเว็บทั้งหมด (ไม่ต้อง build)
- `lib/` ตัวอ่านรูปในเครื่อง (tesseract.js) และ `config.js` ใส่ URL ของ Apps Script
- `Code.gs` โค้ดหลังบ้านสำหรับ Google Apps Script (คีย์ AI เก็บใน Script properties ไม่อยู่ในโค้ด)
- `SETUP-th.txt` ขั้นตอนตั้งค่าหลังบ้านและ AI

## แชร์ลิงก์

GitHub Pages: Settings > Pages > Deploy from a branch > `main` / root ได้ลิงก์ `https://<user>.github.io/<repo>/`
หรือลากโฟลเดอร์นี้ไปวางที่ Netlify Drop
