use std::path::PathBuf;

fn main() {
    let mut out = PathBuf::from("downloads");
    let mut open = true;
    let mut urls: Vec<String> = Vec::new();

    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        match a.as_str() {
            "--out" => {
                if let Some(v) = args.next() {
                    out = PathBuf::from(v);
                }
            }
            "--no-open" => open = false,
            "-h" | "--help" => {
                println!(
                    "fetchr-cli <url> [<url> ...] [--out <dir>] [--no-open]\n\
                     ตัว GUI: ดับเบิลคลิก fetchr.exe"
                );
                return;
            }
            other if other.starts_with("--") => eprintln!("ไม่รู้จักตัวเลือก: {other}"),
            other => urls.push(other.to_string()),
        }
    }

    if urls.is_empty() {
        eprintln!("usage: fetchr-cli <url> [...] [--out <dir>]");
        std::process::exit(1);
    }

    let mut ok = 0usize;
    let mut fail = 0usize;

    for url in &urls {
        println!("ดาวน์โหลด: {url}");
        let mut last = String::new();
        let mut cb = |p: fetchr::Progress| {
            if p.message != last {
                eprintln!("  {}", p.message);
                last = p.message;
            }
        };
        match fetchr::process_url(url, &out, &mut cb) {
            Ok(dir) => {
                ok += 1;
                println!("[ok] {}", dir.display());
                if open {
                    let _ = std::process::Command::new("explorer").arg(&dir).spawn();
                }
            }
            Err(e) => {
                fail += 1;
                eprintln!("[fail] {e}");
            }
        }
    }

    println!("\nเสร็จ: สำเร็จ {ok} / ล้มเหลว {fail}");
    if fail > 0 {
        std::process::exit(2);
    }
}
