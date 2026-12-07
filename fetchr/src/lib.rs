//! Core: download a model URL, unpack meshopt, extract textures, organise into a folder.
use serde_json::{json, Value};
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

const MESHOPT: &str = "EXT_meshopt_compression";

const MODEL_EXTS: &[&str] = &[
    "glb", "gltf", "fbx", "obj", "usdz", "stl", "ply", "3mf", "dae", "x3d", "wrl", "vrm",
];

pub struct Progress {
    pub fraction: Option<f32>,
    pub message: String,
}

/// ตรวจลิงก์ก่อนโหลด: คืนข้อความอธิบายถ้าเป็นลิงก์ที่ไม่ใช่ไฟล์โมเดล
pub fn link_problem(url: &str) -> Option<String> {
    let u = url.trim();
    if !(u.starts_with("http://") || u.starts_with("https://")) {
        return Some("ลิงก์ต้องเริ่มด้วย http:// หรือ https://".to_string());
    }
    if u.contains("/3d-model/")
        || u.contains("/workspace/")
        || u.contains("/posts/")
        || u.contains("hyper3d.ai/")
        || u.contains("meshy.ai/app")
    {
        return Some(
            "ลิงก์นี้เป็นหน้าเว็บ ไม่ใช่ไฟล์โมเดล\n\
             ให้กดปุ่ม \"ลิงก์\" ในส่วนขยาย Tripo Grabber แล้ววางลิงก์ที่คัดลอกมา"
                .to_string(),
        );
    }
    None
}

pub fn process_url(
    url: &str,
    out_dir: &Path,
    cb: &mut dyn FnMut(Progress),
) -> Result<PathBuf, String> {
    if let Some(p) = link_problem(url) {
        return Err(p);
    }

    let name = filename_from(url);
    let base = strip_ext(&name);
    let dir = out_dir.join(&base);
    fs::create_dir_all(&dir).map_err(|e| format!("สร้างโฟลเดอร์ไม่สำเร็จ: {e}"))?;

    cb(Progress {
        fraction: Some(0.0),
        message: format!("กำลังดาวน์โหลด {name}"),
    });

    let mut res = ureq::get(url)
        .call()
        .map_err(|e| format!("ดาวน์โหลดไม่สำเร็จ: {e}"))?;
    let status = res.status();
    if !status.is_success() {
        return Err(format!("เซิร์ฟเวอร์ตอบ HTTP {status} (ลิงก์อาจหมดอายุแล้ว)"));
    }

    let body = res.body_mut();
    let total = body.content_length();
    let mut reader = body.as_reader();
    let mut buf = vec![0u8; 64 * 1024];
    let mut out: Vec<u8> = Vec::with_capacity(total.unwrap_or(0) as usize);
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("อ่านข้อมูลไม่สำเร็จ: {e}"))?;
        if n == 0 {
            break;
        }
        out.extend_from_slice(&buf[..n]);
        if let Some(t) = total {
            if t > 0 {
                cb(Progress {
                    fraction: Some((out.len() as f32 / t as f32).min(1.0)),
                    message: format!(
                        "ดาวน์โหลด {:.1} / {:.1} MB",
                        out.len() as f64 / 1048576.0,
                        t as f64 / 1048576.0
                    ),
                });
            }
        } else {
            cb(Progress {
                fraction: None,
                message: format!("ดาวน์โหลด {:.1} MB", out.len() as f64 / 1048576.0),
            });
        }
    }

    // กันเคสวางลิงก์หน้าเว็บ: ได้ HTML มาแทนไฟล์
    let head = &out[..out.len().min(512)];
    let head_text = String::from_utf8_lossy(head).to_lowercase();
    if head_text.contains("<!doctype html") || head_text.contains("<html") {
        let _ = fs::remove_dir_all(&dir);
        return Err(
            "ลิงก์นี้ไม่ใช่ไฟล์โมเดล (ได้หน้าเว็บ HTML มา)\n\
             กดปุ่ม \"ลิงก์\" ในส่วนขยายเพื่อคัดลอกลิงก์ไฟล์จริง"
                .to_string(),
        );
    }

    let path = dir.join(&name);
    fs::write(&path, &out).map_err(|e| format!("เขียนไฟล์ไม่สำเร็จ: {e}"))?;

    cb(Progress {
        fraction: None,
        message: format!("ได้ไฟล์ {:.2} MB", out.len() as f64 / 1048576.0),
    });

    if name.to_lowercase().ends_with(".glb") {
        handle_glb(&path, &dir, &base, cb)?;
    } else if !is_model_file(&name) {
        return Err("ไฟล์ที่ได้ไม่ใช่นามสกุลโมเดลที่รู้จัก".to_string());
    }

    Ok(dir)
}

fn is_model_file(name: &str) -> bool {
    let ext = name.rsplit('.').next().unwrap_or("").to_lowercase();
    MODEL_EXTS.contains(&ext.as_str())
}

/* ---------- GLB ---------- */

fn handle_glb(
    path: &Path,
    dir: &Path,
    base: &str,
    cb: &mut dyn FnMut(Progress),
) -> Result<(), String> {
    let bytes = fs::read(path).map_err(|e| format!("อ่านไฟล์ไม่สำเร็จ: {e}"))?;
    let (json, bin) = parse_glb(&bytes)?;

    let needs_fix = extensions_list(&json, "extensionsRequired")
        .iter()
        .chain(extensions_list(&json, "extensionsUsed").iter())
        .any(|e| *e == MESHOPT);

    if needs_fix {
        cb(Progress {
            fraction: None,
            message: "กำลังคลาย meshopt...".to_string(),
        });
        let (new_json, new_bin) = decompress_meshopt(&json, &bin)?;
        let fixed = build_glb(&new_json, &new_bin);

        let backup = dir.join(format!("{base}_original.glb"));
        fs::rename(path, &backup).map_err(|e| format!("ย้ายไฟล์เดิมไม่สำเร็จ: {e}"))?;
        let final_path = dir.join(format!("{base}.glb"));
        fs::write(&final_path, &fixed).map_err(|e| format!("เขียน GLB ไม่สำเร็จ: {e}"))?;

        cb(Progress {
            fraction: None,
            message: format!("คลาย meshopt แล้ว ({:.2} MB)", fixed.len() as f64 / 1048576.0),
        });

        extract_textures(&new_json, &new_bin, dir, cb)?;
    } else {
        extract_textures(&json, &bin, dir, cb)?;
    }

    Ok(())
}

fn parse_glb(data: &[u8]) -> Result<(Value, Vec<u8>), String> {
    if data.len() < 20 || &data[0..4] != b"glTF" {
        return Err("ไฟล์ที่ได้ไม่ใช่ GLB ที่ถูกต้อง".into());
    }
    let mut off = 12usize;
    let mut json: Option<Value> = None;
    let mut bin: Vec<u8> = Vec::new();

    while off + 8 <= data.len() {
        let len = u32::from_le_bytes(data[off..off + 4].try_into().unwrap()) as usize;
        let typ = u32::from_le_bytes(data[off + 4..off + 8].try_into().unwrap());
        let start = off + 8;
        let end = (start + len).min(data.len());
        if end < start {
            break;
        }
        match typ {
            0x4E4F_534A => {
                json = Some(
                    serde_json::from_slice(&data[start..end])
                        .map_err(|e| format!("JSON ใน GLB เสีย: {e}"))?,
                );
            }
            0x004E_4942 => bin = data[start..end].to_vec(),
            _ => {}
        }
        off = start + len;
    }

    let json = json.ok_or("GLB ไม่มี JSON chunk")?;
    Ok((json, bin))
}

fn build_glb(json: &Value, bin: &[u8]) -> Vec<u8> {
    let mut j = serde_json::to_vec(json).unwrap_or_default();
    while j.len() % 4 != 0 {
        j.push(b' ');
    }
    let mut b = bin.to_vec();
    while b.len() % 4 != 0 {
        b.push(0);
    }
    let total = 12 + 8 + j.len() + 8 + b.len();
    let mut out = Vec::with_capacity(total);
    out.extend_from_slice(b"glTF");
    out.extend_from_slice(&2u32.to_le_bytes());
    out.extend_from_slice(&(total as u32).to_le_bytes());
    out.extend_from_slice(&(j.len() as u32).to_le_bytes());
    out.extend_from_slice(&0x4E4F_534Au32.to_le_bytes());
    out.extend_from_slice(&j);
    out.extend_from_slice(&(b.len() as u32).to_le_bytes());
    out.extend_from_slice(&0x004E_4942u32.to_le_bytes());
    out.extend_from_slice(&b);
    out
}

fn extensions_list<'a>(json: &'a Value, key: &str) -> Vec<&'a str> {
    json[key]
        .as_array()
        .map(|a| a.iter().filter_map(|v| v.as_str()).collect())
        .unwrap_or_default()
}

fn decompress_meshopt(json: &Value, bin: &[u8]) -> Result<(Value, Vec<u8>), String> {
    let bvs = json["bufferViews"].as_array().cloned().unwrap_or_default();
    let mut decoded: Vec<Option<Vec<u8>>> = vec![None; bvs.len()];

    for (i, bv) in bvs.iter().enumerate() {
        let ext = match bv.get("extensions").and_then(|e| e.get(MESHOPT)) {
            Some(e) => e,
            None => continue,
        };

        if ext["buffer"].as_u64().unwrap_or(0) != 0 {
            return Err("ไฟล์นี้มีหลาย buffer — ยังไม่รองรับ".into());
        }
        let off = ext["byteOffset"].as_u64().unwrap_or(0) as usize;
        let len = ext["byteLength"].as_u64().ok_or("meshopt: ไม่มี byteLength")? as usize;
        let stride = ext["byteStride"].as_u64().ok_or("meshopt: ไม่มี byteStride")? as usize;
        let count = ext["count"].as_u64().ok_or("meshopt: ไม่มี count")? as usize;
        let mode = match ext["mode"].as_str().unwrap_or("ATTRIBUTES") {
            "ATTRIBUTES" => 0u64,
            "TRIANGLES" => 1,
            "INDICES" => 2,
            other => return Err(format!("meshopt mode ที่ไม่รู้จัก: {other}")),
        };
        let filter = match ext["filter"].as_str().unwrap_or("NONE") {
            "NONE" => 0u64,
            "OCTAHEDRAL" => 1,
            "QUATERNION" => 2,
            "EXPONENTIAL" => 3,
            "COLOR" => 4,
            other => return Err(format!("meshopt filter ที่ไม่รู้จัก: {other}")),
        };

        let src = bin
            .get(off..off.saturating_add(len))
            .ok_or("meshopt: ตำแหน่งข้อมูลเกินไฟล์")?;
        let size = stride
            .checked_mul(count)
            .ok_or("meshopt: ขนาดข้อมูลเกินพิกัด")?;
        let mut dst = vec![0u8; size];

        let rc = unsafe {
            match mode {
                0 => meshopt::ffi::meshopt_decodeVertexBuffer(
                    dst.as_mut_ptr().cast(),
                    count,
                    stride,
                    src.as_ptr(),
                    src.len(),
                ),
                1 => meshopt::ffi::meshopt_decodeIndexBuffer(
                    dst.as_mut_ptr().cast(),
                    count,
                    stride,
                    src.as_ptr(),
                    src.len(),
                ),
                2 => meshopt::ffi::meshopt_decodeIndexSequence(
                    dst.as_mut_ptr().cast(),
                    count,
                    stride,
                    src.as_ptr(),
                    src.len(),
                ),
                _ => -1,
            }
        };

        if rc != 0 {
            return Err(format!("meshopt decode ล้มเหลว (mode {mode}, rc {rc})"));
        }

        if mode == 0 && filter != 0 {
            unsafe {
                match filter {
                    1 => meshopt::ffi::meshopt_decodeFilterOct(dst.as_mut_ptr().cast(), count, stride),
                    2 => meshopt::ffi::meshopt_decodeFilterQuat(dst.as_mut_ptr().cast(), count, stride),
                    3 => meshopt::ffi::meshopt_decodeFilterExp(dst.as_mut_ptr().cast(), count, stride),
                    4 => meshopt::ffi::meshopt_decodeFilterColor(dst.as_mut_ptr().cast(), count, stride),
                    _ => return Err(format!("meshopt filter ที่ไม่รู้จัก: {filter}")),
                }
            }
        }

        decoded[i] = Some(dst);
    }

    let mut refs: Vec<usize> = Vec::new();
    let mut add_ref = |idx: usize| {
        if !refs.contains(&idx) {
            refs.push(idx);
        }
    };
    for acc in json["accessors"].as_array().into_iter().flatten() {
        if let Some(v) = acc["bufferView"].as_u64() {
            add_ref(v as usize);
        }
    }
    for img in json["images"].as_array().into_iter().flatten() {
        if let Some(v) = img["bufferView"].as_u64() {
            add_ref(v as usize);
        }
    }
    refs.retain(|i| *i < bvs.len());
    refs.sort_unstable();

    let mut new_bin: Vec<u8> = Vec::new();
    let mut new_bvs: Vec<Value> = Vec::new();
    let mut map: HashMap<usize, usize> = HashMap::new();

    for old in &refs {
        let bv = &bvs[*old];
        let data: Cow<[u8]> = match &decoded[*old] {
            Some(d) => Cow::Borrowed(d.as_slice()),
            None => {
                let off = bv["byteOffset"].as_u64().unwrap_or(0) as usize;
                let len = bv["byteLength"].as_u64().unwrap_or(0) as usize;
                Cow::Owned(
                    bin.get(off..off.saturating_add(len))
                        .map(|s| s.to_vec())
                        .unwrap_or_default(),
                )
            }
        };

        while new_bin.len() % 4 != 0 {
            new_bin.push(0);
        }
        let mut nb = json!({
            "buffer": 0,
            "byteOffset": new_bin.len(),
            "byteLength": data.len()
        });
        if let Some(s) = bv["byteStride"].as_u64() {
            nb["byteStride"] = json!(s);
        }
        if let Some(t) = bv["target"].as_u64() {
            nb["target"] = json!(t);
        }
        new_bin.extend_from_slice(data.as_ref());

        map.insert(*old, new_bvs.len());
        new_bvs.push(nb);
    }

    let mut new_json = json.clone();

    if let Some(accs) = new_json["accessors"].as_array_mut() {
        for acc in accs.iter_mut() {
            if let Some(v) = acc["bufferView"].as_u64() {
                if let Some(n) = map.get(&(v as usize)) {
                    acc["bufferView"] = json!(n);
                }
            }
        }
    }
    if let Some(imgs) = new_json["images"].as_array_mut() {
        for img in imgs.iter_mut() {
            if let Some(v) = img["bufferView"].as_u64() {
                if let Some(n) = map.get(&(v as usize)) {
                    img["bufferView"] = json!(n);
                }
            }
        }
    }

    new_json["bufferViews"] = Value::Array(new_bvs);
    new_json["buffers"] = json!([{ "byteLength": new_bin.len() }]);

    for key in ["extensionsUsed", "extensionsRequired"] {
        if let Some(arr) = new_json[key].as_array_mut() {
            arr.retain(|v| v.as_str() != Some(MESHOPT));
        }
        let empty = new_json[key].as_array().map(|a| a.is_empty()).unwrap_or(false);
        if empty {
            if let Some(obj) = new_json.as_object_mut() {
                obj.remove(key);
            }
        }
    }

    Ok((new_json, new_bin))
}

/* ---------- textures ---------- */

fn extract_textures(
    json: &Value,
    bin: &[u8],
    dir: &Path,
    cb: &mut dyn FnMut(Progress),
) -> Result<(), String> {
    let images = match json["images"].as_array() {
        Some(a) => a,
        None => return Ok(()),
    };
    let bvs = json["bufferViews"].as_array().cloned().unwrap_or_default();

    let tex_dir = dir.join("textures");
    let mut used: HashSet<String> = HashSet::new();
    let mut count = 0usize;

    for (i, img) in images.iter().enumerate() {
        let bv_idx = match img["bufferView"].as_u64() {
            Some(v) => v as usize,
            None => continue,
        };
        let bv = match bvs.get(bv_idx) {
            Some(v) => v,
            None => continue,
        };
        let off = bv["byteOffset"].as_u64().unwrap_or(0) as usize;
        let len = bv["byteLength"].as_u64().unwrap_or(0) as usize;
        let data = match bin.get(off..off.saturating_add(len)) {
            Some(d) => d,
            None => continue,
        };

        let ext = ext_for_mime(img["mimeType"].as_str().unwrap_or(""));
        let raw_name = img["name"].as_str().unwrap_or("");
        let default_name = format!("texture_{i}");
        let chosen = if raw_name.is_empty() {
            default_name.as_str()
        } else {
            raw_name
        };
        let mut name = sanitize(chosen);
        name = strip_ext(&name);

        let mut fname = format!("{name}{ext}");
        let mut n = 1;
        while used.contains(&fname.to_lowercase()) {
            fname = format!("{name}_{n}{ext}");
            n += 1;
        }
        used.insert(fname.to_lowercase());

        fs::create_dir_all(&tex_dir)
            .map_err(|e| format!("สร้างโฟลเดอร์ texture ไม่สำเร็จ: {e}"))?;
        fs::write(tex_dir.join(&fname), data)
            .map_err(|e| format!("เขียน texture ไม่สำเร็จ: {e}"))?;
        count += 1;
    }

    if count > 0 {
        cb(Progress {
            fraction: None,
            message: format!("แยก texture {count} ไฟล์"),
        });
    }

    Ok(())
}

fn ext_for_mime(mime: &str) -> &'static str {
    let m = mime.to_lowercase();
    if m.contains("jpeg") || m.contains("jpg") {
        ".jpg"
    } else if m.contains("png") {
        ".png"
    } else if m.contains("webp") {
        ".webp"
    } else if m.contains("ktx2") {
        ".ktx2"
    } else if m.contains("basis") {
        ".basis"
    } else {
        ".bin"
    }
}

/* ---------- naming ---------- */

pub fn filename_from(url: &str) -> String {
    let no_query = url.split(['?', '#']).next().unwrap_or("");
    let last = no_query
        .rsplit('/')
        .find(|s| !s.is_empty())
        .unwrap_or("model.glb");
    let mut name = sanitize(&percent_decode(last));
    if !has_ext(&name) {
        name.push_str(".glb");
    }
    if name.is_empty() {
        name = "model.glb".into();
    }
    name
}

fn has_ext(s: &str) -> bool {
    match s.rfind('.') {
        Some(i) => {
            let ext = &s[i + 1..];
            ext.len() >= 2 && ext.len() <= 5 && ext.chars().all(|c| c.is_ascii_alphanumeric())
        }
        None => false,
    }
}

fn strip_ext(s: &str) -> String {
    if !has_ext(s) {
        return s.to_string();
    }
    let dot = s.rfind('.').unwrap();
    let base = &s[..dot];
    if base.is_empty() {
        s.to_string()
    } else {
        base.to_string()
    }
}

fn sanitize(s: &str) -> String {
    let mut out: String = s
        .chars()
        .map(|c| match c {
            '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            c if (c as u32) < 0x20 => '_',
            c => c,
        })
        .collect();
    if out.chars().count() > 100 {
        out = out.chars().take(100).collect();
    }
    out.trim().to_string()
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = &s[i + 1..i + 3];
            if let Ok(v) = u8::from_str_radix(hex, 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}
