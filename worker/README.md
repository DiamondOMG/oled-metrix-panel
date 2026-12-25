# Pixel Home AI Worker (สำหรับ Company OS Ubuntu)

Worker แบบ pull-only สำหรับดึงคำสั่ง `ai-job-*` จาก Supabase มาสร้างภาพ/GIF ขนาด 96×16 (≤ 12 KiB) แล้วอัปกลับเข้าคลังสื่อ "ของฉัน" ในห้องเดิมโดยอัตโนมัติ (ไม่ต้องเปิดพอร์ตเข้าเครื่อง Ubuntu และไม่รันโค้ดจาก AI โดยตรง)

## ติดตั้งบน Ubuntu ออฟฟิศ

1. คัดลอกไฟล์ในโฟลเดอร์ `worker/` ไปที่ `~/company-os/panel-ai-worker/` และลง `pillow`:
   ```bash
   mkdir -p ~/company-os/panel-ai-worker
   python3 -m pip install --user pillow
   ```

2. สร้างไฟล์ `~/company-os/panel-ai-worker/.env` (สิทธิ์ `chmod 600`):
   ```env
   SUPABASE_URL=https://<project>.supabase.co
   SUPABASE_SECRET_KEY=<service_role_or_secret_key>
   POLL_SECONDS=5

   # เลือกใช้ gemini_cli (ใช้โควต้า CLI บนเครื่อง) หรือ gemini_api
   AI_PROVIDER=gemini_api
   GEMINI_API_KEY=<your_gemini_api_key>
   GEMINI_MODEL=gemini-2.5-flash
   ```

3. ทดสอบ renderer แล้วเปิดเป็น systemd user service:
   ```bash
   python3 ~/company-os/panel-ai-worker/ai_panel_worker.py --self-test
   cp ~/company-os/panel-ai-worker/company-os-panel-ai.service ~/.config/systemd/user/
   systemctl --user daemon-reload
   systemctl --user enable --now company-os-panel-ai.service
   ```
