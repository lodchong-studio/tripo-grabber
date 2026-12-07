# Tripo Grabber

ส่วนขยาย **Chrome / Edge** พร้อมเครื่องมือคลายไฟล์ GLB (`meshopt` / `draco`) สำหรับดักจับและดาวน์โหลดโมเดล 3D ที่ **Tripo Studio** และ **Hyper3D Rodin** โหลดลงเบราว์เซอร์ เพื่อนำเข้า Blender ได้ทันที

- ทำงานในเครื่อง 100% ไม่ต้องใช้ API key และไม่มีการส่งข้อมูลออกไปภายนอก
- แยกไฟล์ texture (`Color`, `ORM`, `Normal`) ออกมาให้แก้ไขต่อใน Photoshop / Substance ได้ทันที (โดยยังคงฝังไว้ใน GLB ให้ Blender แสดงผลได้ตามปกติ)
- มีทั้ง **Watcher อัตโนมัติ** (Node.js), **ตัวโหลด GUI** (`fetchr` เขียนด้วย Rust), และ **Blender Retopo Add-on** (Instant Meshes + Quadriflow)

> **ข้อควรทราบ:** เครื่องมือนี้สร้างขึ้นเพื่อช่วยให้คุณจัดการและนำเข้าโมเดล 3D ที่ **คุณสร้างขึ้นเอง** เข้าสู่ Blender ได้สะดวกขึ้น โปรดใช้งานอย่างเคารพข้อกำหนดการให้บริการของ Tripo / Hyper3D

---

## สิ่งที่ต้องมี (Prerequisites)

- **Chrome** หรือ **Microsoft Edge** (เวอร์ชัน 111 ขึ้นไป)
- **Node.js** (แนะนำ v18 ขึ้นไป) — สำหรับใช้เครื่องมือคลายไฟล์ GLB (`fix-glb.bat` / `watch-fixed.bat`)
- *(ไม่บังคับ)* **Rust / Cargo** — เฉพาะกรณีต้องการคอมไพล์โปรแกรม GUI `fetchr` เอง
- *(ไม่บังคับ)* **Blender 4.2+** และ **Instant Meshes** — เฉพาะกรณีต้องการใช้ Add-on ลดโพลิกอน (`blender_addons/instant_meshes_bridge.py`)

---

## วิธีติดตั้ง

### 1. ดาวน์โหลดโปรเจกต์
```bash
git clone https://github.com/lodchong-studio/tripo-grabber.git
cd tripo-grabber
npm install
```
*(หรือกด **Code → Download ZIP** จากหน้า GitHub แล้วแตกไฟล์ไปไว้ในโฟลเดอร์ที่ต้องการ จากนั้นเปิด Terminal ในโฟลเดอร์นั้นแล้วรัน `npm install`)*

### 2. ติดตั้งส่วนขยายใน Chrome / Edge
1. เปิด Chrome ไปที่ `chrome://extensions` (หรือ Edge ไปที่ `edge://extensions`)
2. เปิดสวิตช์ **Developer mode** ที่มุมขวาบน
3. กด **Load unpacked** แล้วเลือกโฟลเดอร์ `extension` ภายในโปรเจกต์นี้
4. กดปักหมุด (Pin) ไอคอน **Tripo Grabber** ไว้บนแถบเครื่องมือ

> **หมายเหตุ:** ห้ามย้ายหรือลบโฟลเดอร์โปรเจกต์หลังจาก Load unpacked แล้ว หากย้ายโฟลเดอร์จะต้อง Load unpacked ใหม่อีกครั้ง

### 3. เปิดใช้ปุ่ม "เปิด Watcher" ในส่วนขยาย (ทำครั้งเดียว)
เพื่อให้สามารถกดปุ่ม **เปิด Watcher** จากในหน้าต่างส่วนขยายได้เลย (เปิด `watch-fixed` แบบซ่อนหน้าต่างให้ทำงานเบื้องหลัง ไม่ต้องคอยดับเบิลคลิก `.bat` เองทุกครั้ง):
1. ดับเบิลคลิก **`install-native-host.bat`** ในโฟลเดอร์โปรเจกต์ (สคริปต์จะค้นหา Extension ID ของ Tripo Grabber ใน Chrome / Edge ให้อัตโนมัติ)
2. กลับไปที่ `chrome://extensions` แล้วกดปุ่ม **Reload** (ไอคอนลูกศรหมุน) ที่การ์ด Tripo Grabber 1 ครั้ง
3. คลิกเปิดไอคอนส่วนขยาย → กดปุ่ม **เปิด Watcher** ด้านบนได้เลย (ไฟสถานะจะเปลี่ยนเป็นสีเขียว `Watcher: ทำงานเบื้องหลังอยู่` และสามารถกด **หยุด Watcher** ได้ทุกเมื่อ)

### 4. ตั้งโฟลเดอร์ดาวน์โหลดสำหรับโหมดอัตโนมัติ (Watcher)
หากต้องการใช้ `watch-fixed.bat` เพื่อให้แปลงไฟล์อัตโนมัติทันทีที่โหลดเสร็จ:
1. ไปที่ `chrome://settings/downloads`
2. เปลี่ยน **Location** เป็นโฟลเดอร์ `downloads` ภายในโปรเจกต์นี้ (เช่น `<path-to-repo>\downloads`)
3. ไฟล์ที่โหลดผ่านส่วนขยายจะถูกจัดเก็บแยกเป็นโฟลเดอร์ต่อโมเดลไว้ใน `downloads\tripo-grabber\`

---

## วิธีใช้งาน

### ขั้นตอนดาวน์โหลดจาก Tripo Studio / Hyper3D Rodin
1. เปิด `https://studio.tripo3d.ai/` หรือ `https://hyper3d.ai/workspace/rodin` แล้วสร้างหรือเปิดโมเดลของคุณตามปกติ
2. เปิดโมเดลให้แสดงในหน้า 3D viewer
3. **สำหรับ Tripo Studio:** กดปุ่ม **Export** ในเว็บหนึ่งครั้ง (เลือก **GLB**) เพื่อกระตุ้นให้เว็บโหลดไฟล์ความละเอียดเต็ม (ถ้าไม่อยากเก็บไฟล์ที่เว็บเซฟซ้ำ สามารถกดยกเลิกการเซฟของเว็บได้)
4. คลิกไอคอนส่วนขยาย **Tripo Grabber** → จะเห็นรายการไฟล์โมเดลพร้อมขนาดและสถานะ texture / meshopt
5. กด **โหลด** ทีละไฟล์ หรือ **ดาวน์โหลดโมเดลทั้งหมด**

**ปุ่มอื่น ๆ ใน Popup:**
- **สแกน** — ค้นหาไฟล์ที่หน้าเว็บโหลดไปแล้วผ่าน `performance` entries (เผื่อดักไม่ทันตอนเปิดหน้า)
- **ล้าง / ล้างหมด** — ล้างรายการของแท็บปัจจุบัน หรือล้างทุกแท็บ
- **ลิงก์** — คัดลอก URL ไฟล์เพื่อนำไปวางใน `fetch.bat` (`fetchr`)
- **เปิด** — เปิด Explorer พร้อมไฮไลต์ไฟล์ที่ดาวน์โหลดเสร็จแล้ว
- **โฟลเดอร์** — เปิดโฟลเดอร์ดาวน์โหลด
- **แสดงไฟล์ประกอบ** — แสดงไฟล์ `.bin` และ texture (ใช้เฉพาะกรณีได้ไฟล์ `.gltf` แบบแยกชิ้น)

---

## การแก้ปัญหา GLB เปิดใน Blender ไม่ได้ (`EXT_meshopt_compression`)

โมเดล `.glb` ที่ export จาก Tripo มักบีบอัดด้วย `EXT_meshopt_compression` ซึ่ง add-on glTF ของ Blender ยังไม่รองรับ ทำให้เปิดแล้วขึ้น error:
```text
Extension EXT_meshopt_compression is not available on this addon version
```

คุณสามารถคลายไฟล์ได้ **3 วิธี** เลือกใช้ตามสะดวก:

### วิธีที่ 1: ลากไฟล์มาวาง (ง่ายที่สุด)
ลากไฟล์ `.glb` (1 หรือหลายไฟล์) มาวางบนไฟล์ **`fix-glb.bat`**
→ จะได้ไฟล์ `*_fixed.glb` วางอยู่ข้างไฟล์เดิม ให้นำไฟล์ `*_fixed.glb` ไปเปิดใน Blender

หรือรันผ่านบรรทัดคำสั่ง:
```bash
node tools/fix-glb.mjs "path/to/model.glb"
```

### วิธีที่ 2: แปลงอัตโนมัติทุกไฟล์ (Watcher เบื้องหลัง)
- **ผ่านปุ่มในส่วนขยาย (แนะนำ):** กดปุ่ม **เปิด Watcher** ที่แถบด้านบนของ popup → ระบบจะเปิด watcher แบบซ่อนหน้าต่างให้ทำงานเบื้องหลังทันที (ต้องรัน `install-native-host.bat` ครั้งแรกก่อน)
- **หรือเปิดด้วยตัวเอง:** ดับเบิลคลิก **`watch-fixed.bat`** ทิ้งไว้ หรือรัน **`enable-autostart.bat`** เพื่อให้เริ่มทำงานแบบซ่อนหน้าต่างทุกครั้งที่เปิดเครื่อง (หยุดด้วย `stop-watcher.bat` หรือยกเลิกด้วย `disable-autostart.bat`)

เมื่อมีไฟล์ `.glb` แบบ `meshopt` โหลดเข้ามาใหม่ในโฟลเดอร์ `downloads\`:
```text
downloads\tripo-grabber\
└─ <ชื่อโมเดล>\
   ├─ <ชื่อโมเดล>.glb           ← คลาย meshopt แล้ว เปิดใน Blender ได้ทันที
   ├─ <ชื่อโมเดล>_original.glb  ← ต้นฉบับก่อนคลาย
   └─ textures\
      ├─ Color_*.jpg            (Albedo)
      ├─ ORM_*.jpg              (Occlusion / Roughness / Metallic)
      └─ NormalGL_*.png         (Normal Map)
```
*(หากต้องการแปลงไฟล์เก่าที่มีอยู่แล้วในโฟลเดอร์ ให้รัน `node tools/watch-glb.mjs downloads --all`)*

### วิธีที่ 3: ใช้โปรแกรม GUI `fetchr` (Rust)
เหมาะสำหรับคนที่ไม่อยากเปิด watcher ทิ้งไว้:
1. คอมไพล์ครั้งแรก (ต้องมี Rust / Cargo):
   ```bash
   cd fetchr
   cargo build --release
   ```
2. ในส่วนขยาย กดปุ่ม **ลิงก์** เพื่อคัดลอก URL ไฟล์
3. ดับเบิลคลิก **`fetch.bat`** (หรือ `fetchr\target\release\fetchr.exe`)
4. ลิงก์จากคลิปบอร์ดจะถูกวางให้อัตโนมัติ → กด **ดาวน์โหลด**
5. โปรแกรมจะดาวน์โหลด คลาย `meshopt` แยก `textures\` และเปิดโฟลเดอร์ให้ทันที

---

## (เสริม) Blender Retopo Add-on

ในโฟลเดอร์ `blender_addons/instant_meshes_bridge.py` มี add-on สำหรับลดโพลิกอนใน Blender (รองรับ Blender 4.2+) ด้วย **Quadriflow** และ **Instant Meshes**

**วิธีติดตั้ง:**
1. เปิด Blender → **Edit → Preferences → Add-ons → Install from Disk...** แล้วเลือกไฟล์ `blender_addons/instant_meshes_bridge.py` และติ๊กเปิดใช้งาน
2. *(สำหรับปุ่ม Instant Meshes)* ดาวน์โหลด [Instant Meshes](https://github.com/wjakob/instant-meshes) สำหรับ Windows แล้วแตกไฟล์ไปไว้ที่ `tools/instant-meshes/Instant Meshes.exe` หรือเลือกตำแหน่งไฟล์ `.exe` เองในแถบ **N-panel → แท็บ Retopo** ของ Blender
3. เลือกโมเดล → กด **N** เปิด Sidebar → แท็บ **Retopo** → ตั้งจำนวน Faces แล้วกดรัน (โมเดลเดิมจะถูกซ่อนไว้ไม่ถูกลบ)

---

## หมายเหตุสำหรับ Hyper3D Rodin

- ตัว **Preview** (ก่อนยืนยัน/หักเครดิต) ของ Rodin เป็น geometry ล้วน ไม่มี texture (แต่มี UV มาให้แล้ว สามารถนำไปเพนต์/ใส่ texture ต่อใน Blender ได้)
- บางโหมด preview อาจเป็นไฟล์ `.drc` (Draco raw) ซึ่งเป็น mesh เปล่าไม่มี texture
- ส่วนขยายจะแสดงขนาดไฟล์และจำนวน texture จากหัวไฟล์ GLB ให้เห็นในรายการล่วงหน้า (ถ้าไม่มี texture จะขึ้นแถบสีส้ม)

---

## แก้ปัญหาที่พบบ่อย (Troubleshooting)

| อาการ | สาเหตุ / วิธีแก้ |
|---|---|
| ขึ้น 403 / ไฟล์เสีย | Signed URL จาก CDN หมดอายุ (มีอายุไม่กี่นาที) → กด Export ใหม่แล้วโหลดทันที |
| ได้ GLB ตัวเล็กกว่าที่คาด | นั่นคือตัว preview ความละเอียดต่ำ → ให้ดักตอนกด Export ไม่ใช่ตอนเปิดหน้าแรก |
| GLB เปิดใน Blender ไม่ได้ แต่ FBX ได้ | ไฟล์เป็น `meshopt` → ลากลง `fix-glb.bat` หรือเปิด `watch-fixed.bat` แล้วเปิดไฟล์ที่แปลงแล้ว |
| รายการว่างทั้งที่กด Export | กดปุ่ม **สแกน** ใน popup หรือรีเฟรชหน้าเว็บแล้วกด Export ใหม่อีกครั้ง |
| `fetchr` เตือนว่า "ลิงก์นี้เป็นหน้าเว็บ" | คัดลอกผิดลิงก์ — ต้องกดปุ่ม **ลิงก์** จากใน popup ของส่วนขยาย ไม่ใช่ URL บนแถบเบราว์เซอร์ |
| ได้ `.gltf` แล้วเปิดใน Blender เป็นสีขาว | กดเปิด **แสดงไฟล์ประกอบ** ใน popup แล้วโหลด `.bin` และ texture ให้ครบ |

---

## โครงสร้างโปรเจกต์

```text
tripo-grabber/
├─ extension/               ส่วนขยาย Chrome/Edge (Manifest V3)
│  ├─ manifest.json
│  ├─ background.js         ดัก network + จัดการดาวน์โหลด + badge
│  ├─ hook.js               hook fetch/XHR/blob + ตรวจหัวไฟล์ GLB
│  ├─ bridge.js             ตัวกลางระหว่าง hook กับ service worker
│  └─ popup.html/.css/.js   หน้าต่าง UI รายการไฟล์
├─ tools/                   สคริปต์ Node.js, PowerShell และ Python
│  ├─ fix-glb.mjs           คลาย meshopt + draco → GLB มาตรฐาน
│  ├─ watch-glb.mjs         เฝ้าโฟลเดอร์และแปลงไฟล์อัตโนมัติ
│  ├─ native-host.mjs/.bat  Native Messaging Host ให้ส่วนขยายสั่งเปิด/ปิด watcher เบื้องหลัง
│  ├─ install-native-host.ps1 สคริปต์ลงทะเบียน Native Host อัตโนมัติ
│  ├─ inspect-glb.js        ตรวจสอบโครงสร้าง GLB (tris, UV, textures, extensions)
│  └─ blender-import-test.py ทดสอบ import ด้วย Blender แบบ headless
├─ install-native-host.bat  ติดตั้งตัวเชื่อมปุ่ม "เปิด Watcher" ใน Chrome/Edge (รันครั้งเดียว)
├─ uninstall-native-host.bat ถอนการติดตั้ง Native Host
├─ fetchr/                  โปรแกรม Rust (GUI + CLI) สำหรับโหลดและคลาย GLB ในคลิกเดียว
├─ blender_addons/          Add-on ลดโพลิกอนใน Blender (Instant Meshes + Quadriflow)
├─ fix-glb.bat              ลากไฟล์ .glb มาวางเพื่อคลายไฟล์
├─ fetch.bat                เปิดโปรแกรม GUI fetchr
├─ watch-fixed.bat          เปิด watcher (แสดง log)
├─ watch-fixed-silent.bat   เปิด watcher แบบซ่อนหน้าต่าง
├─ enable-autostart.bat     ตั้งให้ watcher เริ่มอัตโนมัติเมื่อเปิดเครื่อง
├─ disable-autostart.bat    ยกเลิก autostart
└─ stop-watcher.bat         หยุด watcher ที่กำลังรันอยู่
```

## คำสั่ง CLI ทั้งหมด

| คำสั่ง | หน้าที่ |
|---|---|
| `node tools/inspect-glb.js <file.glb>` | ดูจำนวน tris, UV, material, texture, extensions |
| `node tools/fix-glb.mjs <file.glb>` | คลาย meshopt/draco → สร้าง `*_fixed.glb` ข้างไฟล์เดิม |
| `node tools/fix-glb.mjs *.glb --out downloads/fixed` | แปลงหลายไฟล์ลงโฟลเดอร์เดียว |
| `node tools/fix-glb.mjs <file.glb> --textures-only` | แยกเฉพาะไฟล์ texture โดยไม่เขียน GLB ใหม่ |
| `node tools/watch-glb.mjs downloads` | เฝ้าโฟลเดอร์และแปลงไฟล์ใหม่ให้เอง (เติม `--all` เพื่อแปลงย้อนหลัง) |

---

## License

เผยแพร่ภายใต้สัญญาอนุญาต [MIT License](LICENSE) — ใช้งาน แก้ไข และแจกจ่ายได้ฟรี
