#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use eframe::egui;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::time::Duration;

enum Msg {
    Progress(Option<f32>, String),
    Log(String, bool),
    Done(PathBuf),
    Failed(String),
}

struct App {
    url: String,
    log: Vec<(String, bool)>,
    status: String,
    fraction: Option<f32>,
    busy: bool,
    out_dir: PathBuf,
    last_dir: Option<PathBuf>,
    open_on_done: bool,
    tx: Sender<Msg>,
    rx: Receiver<Msg>,
}

impl App {
    fn new(cc: &eframe::CreationContext<'_>) -> Self {
        setup_fonts(&cc.egui_ctx);
        let (tx, rx) = channel();

        let url = read_clipboard().unwrap_or_default();

        Self {
            url,
            log: Vec::new(),
            status: "วางลิงก์ แล้วกดดาวน์โหลด".to_string(),
            fraction: None,
            busy: false,
            out_dir: default_out_dir(),
            last_dir: None,
            open_on_done: true,
            tx,
            rx,
        }
    }

    fn start(&mut self) {
        let url = self.url.trim().to_string();
        if url.is_empty() {
            self.status = "ยังไม่ได้วางลิงก์".to_string();
            return;
        }
        if let Some(problem) = fetchr::link_problem(&url) {
            self.status = "ลิงก์ไม่ถูกต้อง".to_string();
            self.log.push((problem, true));
            return;
        }

        self.busy = true;
        self.fraction = Some(0.0);
        self.log.clear();
        self.status = "เริ่มดาวน์โหลด...".to_string();

        let tx = self.tx.clone();
        let out = self.out_dir.clone();

        std::thread::spawn(move || {
            let mut cb = |p: fetchr::Progress| {
                let _ = tx.send(Msg::Progress(p.fraction, p.message));
            };
            match fetchr::process_url(&url, &out, &mut cb) {
                Ok(dir) => {
                    let _ = tx.send(Msg::Log(format!("บันทึกไว้ที่: {}", dir.display()), false));
                    let _ = tx.send(Msg::Done(dir));
                }
                Err(e) => {
                    let _ = tx.send(Msg::Failed(e));
                }
            }
        });
    }
}

impl eframe::App for App {
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        while let Ok(msg) = self.rx.try_recv() {
            match msg {
                Msg::Progress(f, m) => {
                    if f.is_some() {
                        self.fraction = f;
                    }
                    self.status = m.clone();
                    if !m.starts_with("ดาวน์โหลด ") {
                        self.log.push((m, false));
                    }
                }
                Msg::Log(m, err) => self.log.push((m, err)),
                Msg::Done(dir) => {
                    self.busy = false;
                    self.fraction = Some(1.0);
                    self.status = "เสร็จแล้ว".to_string();
                    if self.open_on_done {
                        open_folder(&dir);
                    }
                    self.last_dir = Some(dir);
                }
                Msg::Failed(e) => {
                    self.busy = false;
                    self.fraction = None;
                    self.status = "ล้มเหลว".to_string();
                    self.log.push((e, true));
                }
            }
        }

        if self.busy {
            ui.ctx().request_repaint_after(Duration::from_millis(80));
        }

        egui::Frame::central_panel(ui.style()).show(ui, |ui| {
            ui.add_space(4.0);
            ui.horizontal(|ui| {
                ui.heading("Tripo Grabber");
                ui.label(
                    egui::RichText::new("วางลิงก์ → ได้โฟลเดอร์โมเดลพร้อม texture")
                        .weak()
                        .size(12.0),
                );
            });

            ui.add_space(12.0);
            ui.label("ลิงก์ไฟล์โมเดล");
            ui.horizontal(|ui| {
                let btn_w = 64.0;
                let w = (ui.available_width() - btn_w - 8.0).max(120.0);
                let resp = ui.add_sized(
                    [w, 28.0],
                    egui::TextEdit::singleline(&mut self.url)
                        .hint_text("https://cdn.tripo3d.ai/....glb")
                        .font(egui::TextStyle::Monospace),
                );
                if resp.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter)) && !self.busy
                {
                    self.start();
                }
                if ui.add_sized([btn_w, 28.0], egui::Button::new("วาง")).clicked() {
                    if let Some(t) = read_clipboard() {
                        self.url = t;
                        self.status = "วางลิงก์แล้ว".to_string();
                    } else {
                        self.status = "คลิปบอร์ดไม่มีลิงก์".to_string();
                    }
                }
            });

            if !self.url.trim().is_empty() {
                if let Some(problem) = fetchr::link_problem(self.url.trim()) {
                    if let Some(first) = problem.lines().next() {
                        ui.colored_label(egui::Color32::from_rgb(230, 160, 58), first);
                    }
                }
            }

            ui.add_space(10.0);
            ui.horizontal(|ui| {
                let can = !self.busy && !self.url.trim().is_empty();
                if ui
                    .add_enabled(can, egui::Button::new(egui::RichText::new("ดาวน์โหลด").strong()))
                    .clicked()
                {
                    self.start();
                }

                let has_dir = self.last_dir.is_some();
                if ui
                    .add_enabled(has_dir, egui::Button::new("เปิดโฟลเดอร์"))
                    .clicked()
                {
                    if let Some(d) = &self.last_dir {
                        open_folder(d);
                    }
                }

                if ui.button("ล้าง log").clicked() {
                    self.log.clear();
                }

                ui.checkbox(&mut self.open_on_done, "เปิดโฟลเดอร์เมื่อเสร็จ");
            });

            ui.add_space(6.0);
            ui.label(
                egui::RichText::new(format!("บันทึกที่: {}", self.out_dir.display()))
                    .weak()
                    .size(11.0),
            );

            ui.add_space(12.0);
            ui.add(
                egui::ProgressBar::new(self.fraction.unwrap_or(0.0))
                    .show_percentage()
                    .animate(self.busy),
            );
            ui.add_space(4.0);
            ui.label(&self.status);

            ui.add_space(10.0);
            ui.separator();
            ui.add_space(6.0);

            let h = (ui.available_height() - 8.0).max(80.0);
            egui::ScrollArea::vertical()
                .stick_to_bottom(true)
                .max_height(h)
                .auto_shrink([false, false])
                .show(ui, |ui| {
                    if self.log.is_empty() {
                        ui.label(
                            egui::RichText::new(
                                "1) กดปุ่ม \"ลิงก์\" ในส่วนขยาย Tripo Grabber\n\
                                 2) เปิดโปรแกรมนี้ — ลิงก์จะถูกวางให้อัตโนมัติ\n\
                                 3) กด ดาวน์โหลด แล้วรอสักครู่",
                            )
                            .weak(),
                        );
                    }
                    for (line, err) in &self.log {
                        let color = if *err {
                            egui::Color32::from_rgb(255, 120, 120)
                        } else {
                            ui.visuals().text_color()
                        };
                        ui.colored_label(color, line);
                    }
                });
        });
    }
}

fn open_folder(path: &Path) {
    let _ = std::process::Command::new("explorer").arg(path).spawn();
}

fn read_clipboard() -> Option<String> {
    let mut cb = arboard::Clipboard::new().ok()?;
    let text = cb.get_text().ok()?;
    let t = text.trim();
    if t.starts_with("http://") || t.starts_with("https://") {
        Some(t.to_string())
    } else {
        None
    }
}

fn default_out_dir() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        let mut p = exe.as_path();
        // <root>\fetchr\target\release\fetchr.exe -> <root>\downloads
        for _ in 0..4 {
            match p.parent() {
                Some(parent) => p = parent,
                None => break,
            }
        }
        let candidate = p.join("downloads");
        if let Some(parent) = candidate.parent() {
            if parent.exists() {
                return candidate;
            }
        }
    }
    PathBuf::from("downloads")
}

fn setup_fonts(ctx: &egui::Context) {
    const CANDIDATES: &[&str] = &[
        "C:/Windows/Fonts/leelawui.ttf",
        "C:/Windows/Fonts/LeelaUIb.ttf",
        "C:/Windows/Fonts/tahoma.ttf",
        "C:/Windows/Fonts/arial.ttf",
    ];

    for path in CANDIDATES {
        if let Ok(data) = std::fs::read(path) {
            let mut fonts = egui::FontDefinitions::default();
            fonts.font_data.insert(
                "thai".to_owned(),
                std::sync::Arc::new(egui::FontData::from_owned(data)),
            );
            if let Some(f) = fonts.families.get_mut(&egui::FontFamily::Proportional) {
                f.insert(0, "thai".to_owned());
            }
            if let Some(f) = fonts.families.get_mut(&egui::FontFamily::Monospace) {
                f.push("thai".to_owned());
            }
            ctx.set_fonts(fonts);
            return;
        }
    }
}

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([560.0, 600.0])
            .with_min_inner_size([460.0, 480.0])
            .with_title("Tripo Grabber"),
        ..Default::default()
    };

    eframe::run_native(
        "Tripo Grabber",
        options,
        Box::new(|cc| Ok(Box::new(App::new(cc)))),
    )
}
