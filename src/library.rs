//! Local library: videos of one chosen folder in `library.db`, kept up to date by scans and a folder watcher.
//! One background thread owns the database; the UI thread only sends it messages, so nothing here blocks the window.
use crate::{covers, names};
use notify::{RecursiveMode, Watcher};
use rusqlite::{Connection, OptionalExtension, params};
use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
    sync::mpsc::{self, RecvTimeoutError, Sender},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

/// What the Library view asks for (ids are `media_items.id`; on an episode, the whole series is meant except for Play).
#[derive(Debug, PartialEq)]
pub enum Op {
    /// "Klasör seç": the folder dialog, then a scan.
    Pick,
    /// "Yenile".
    Scan,
    /// Open the file in the default player.
    Play(i64),
    /// Show the file in Explorer.
    Reveal(i64),
    Watched(i64, bool),
    /// Choose a poster image file.
    Poster(i64),
    Title(i64, String),
    /// The player: where it is and the video's length, in seconds (this episode only).
    Pos(i64, f64, f64),
    /// The player's volume 0..1 and muted, for next time (the Library page has no storage of its own).
    Volume(f64, bool),
}

pub enum Msg {
    Op(Op),
    /// Send the state to the Library view.
    State,
    Fs(notify::Result<notify::Event>),
    /// A poster search finished: (key, Ok(Some(file)) found / Ok(None) none / Err offline).
    Poster(String, Result<Option<PathBuf>, ()>),
}

/// A new or changed file must stay this long the same size (and unlocked) before it is added.
const SETTLE: Duration = Duration::from_secs(2);
const VIDEO: [&str; 4] = ["mp4", "mkv", "webm", "avi"];

pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    let c = Connection::open(path)?;
    c.execute_batch(
        "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;
         CREATE TABLE IF NOT EXISTS media_items(
           id INTEGER PRIMARY KEY, title TEXT NOT NULL, series_name TEXT, season INTEGER, episode INTEGER,
           file_path TEXT NOT NULL UNIQUE, poster_path TEXT, duration_sec REAL,
           last_position_sec REAL NOT NULL DEFAULT 0, watched INTEGER NOT NULL DEFAULT 0, added_at INTEGER NOT NULL);
         CREATE INDEX IF NOT EXISTS media_items_title ON media_items(title);
         CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);",
    )?;
    Ok(c)
}

pub fn is_video(p: &Path) -> bool {
    p.extension().and_then(|e| e.to_str()).is_some_and(|e| VIDEO.iter().any(|v| e.eq_ignore_ascii_case(v)))
}

/// Video files under `dir`, sub-folders included.
pub fn walk(dir: &Path) -> Vec<PathBuf> {
    let (mut out, mut todo) = (Vec::new(), vec![dir.to_path_buf()]);
    while let Some(d) = todo.pop() {
        for e in std::fs::read_dir(&d).into_iter().flatten().flatten() {
            let p = e.path();
            match e.file_type() {
                Ok(t) if t.is_dir() => todo.push(p),
                Ok(_) if is_video(&p) => out.push(p),
                _ => {}
            }
        }
    }
    out
}

/// No one is writing it: it opens while denying others write access (a copy or a download in progress holds it).
pub fn ready(p: &Path) -> bool {
    use std::os::windows::fs::OpenOptionsExt;
    std::fs::OpenOptions::new().read(true).share_mode(1 /* FILE_SHARE_READ */).open(p).is_ok()
}

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}

/// Adds the file (name parsed into title / series / episode). Ok(false): it was already there.
pub fn add(c: &Connection, p: &Path) -> rusqlite::Result<bool> {
    let stem = p.file_stem().map(|s| s.to_string_lossy()).unwrap_or_default();
    let n = names::parse(&stem);
    let title = if n.title.is_empty() { stem.to_string() } else { n.title };
    let (series, se) = match n.episode {
        Some((s, e)) => (Some(title.as_str()), Some((s, e))),
        None => (None, None),
    };
    let added = c.execute(
        "INSERT OR IGNORE INTO media_items(title, series_name, season, episode, file_path, added_at) VALUES(?1,?2,?3,?4,?5,?6)",
        params![title, series, se.map(|x| x.0), se.map(|x| x.1), p.to_string_lossy(), now()],
    )?;
    Ok(added > 0)
}

/// Removes the file, or everything under it if it was a folder.
pub fn remove(c: &Connection, p: &Path) -> rusqlite::Result<usize> {
    let s = p.to_string_lossy();
    c.execute("DELETE FROM media_items WHERE file_path = ?1 OR substr(file_path, 1, length(?2)) = ?2", params![s, format!("{s}\\")])
}

/// Makes the table match `files`: missing rows go; new files are returned (to be added once ready).
pub fn sync(c: &Connection, files: &[PathBuf]) -> rusqlite::Result<Vec<PathBuf>> {
    let mut st = c.prepare("SELECT file_path FROM media_items")?;
    let have: HashSet<PathBuf> = st.query_map([], |r| r.get::<_, String>(0))?.flatten().map(PathBuf::from).collect();
    let on_disk: HashSet<&PathBuf> = files.iter().collect();
    for gone in have.iter().filter(|p| !on_disk.contains(p)) {
        c.execute("DELETE FROM media_items WHERE file_path = ?1", [gone.to_string_lossy()])?;
    }
    Ok(files.iter().filter(|p| !have.contains(*p)).cloned().collect())
}

/// The rows of the Library view: no file paths, only the poster's file name (served by the bar's `hdx` protocol).
pub fn items(c: &Connection) -> Vec<serde_json::Value> {
    let Ok(mut st) = c.prepare(
        "SELECT id, title, series_name, season, episode, poster_path, last_position_sec, duration_sec, watched, file_path FROM media_items",
    ) else { return Vec::new() };
    st.query_map([], |r| {
        let poster: Option<String> = r.get(5)?;
        Ok(serde_json::json!({
            "id": r.get::<_, i64>(0)?, "t": r.get::<_, String>(1)?, "s": r.get::<_, Option<String>>(2)?,
            "n": r.get::<_, Option<i64>>(3)?, "e": r.get::<_, Option<i64>>(4)?,
            "p": poster.as_deref().and_then(|p| Path::new(p).file_name()).map(|f| f.to_string_lossy().into_owned()).filter(|f| !f.is_empty()),
            "pos": r.get::<_, f64>(6)?, "dur": r.get::<_, Option<f64>>(7)?, "w": r.get::<_, bool>(8)?,
            "x": Path::new(&r.get::<_, String>(9)?).extension().map(|e| e.to_string_lossy().to_lowercase()),
        }))
    })
    .map(|rows| rows.flatten().collect())
    .unwrap_or_default()
}

/// The row's series (None for a film).
fn series_of(c: &Connection, id: i64) -> rusqlite::Result<Option<String>> {
    c.query_row("SELECT series_name FROM media_items WHERE id = ?1", [id], |r| r.get(0))
}

/// The row, or every episode of its series.
const GROUP: &str = "WHERE id = ?1 OR (?2 IS NOT NULL AND series_name = ?2)";

pub fn set_watched(c: &Connection, id: i64, on: bool) -> rusqlite::Result<usize> {
    c.execute(&format!("UPDATE media_items SET watched = ?3 {GROUP}"), params![id, series_of(c, id)?, on])
}

/// New name; the poster is searched again under it unless it was chosen by hand (`u-` files).
pub fn rename(c: &Connection, id: i64, title: &str) -> rusqlite::Result<usize> {
    let poster: Option<String> = c.query_row("SELECT poster_path FROM media_items WHERE id = ?1", [id], |r| r.get(0))?;
    let manual = poster.as_deref().and_then(|p| Path::new(p).file_name()).is_some_and(|f| f.to_string_lossy().starts_with("u-"));
    c.execute(
        &format!("UPDATE media_items SET title = ?3, series_name = iif(series_name IS NULL, NULL, ?3), poster_path = iif(?4, poster_path, NULL) {GROUP}"),
        params![id, series_of(c, id)?, title, manual],
    )
}

pub fn set_pos(c: &Connection, id: i64, pos: f64, dur: f64) -> rusqlite::Result<usize> {
    c.execute("UPDATE media_items SET last_position_sec = ?2, duration_sec = ?3 WHERE id = ?1", params![id, pos, dur])
}

pub fn set_volume(c: &Connection, vol: f64, muted: bool) -> rusqlite::Result<usize> {
    c.execute("INSERT OR REPLACE INTO meta VALUES('volume', ?1)", [serde_json::json!([vol, muted]).to_string()])
}

pub fn set_poster(c: &Connection, id: i64, path: &str) -> rusqlite::Result<usize> {
    c.execute(&format!("UPDATE media_items SET poster_path = ?3 {GROUP}"), params![id, series_of(c, id)?, path])
}

fn path_of(c: &Connection, id: i64) -> Option<PathBuf> {
    c.query_row("SELECT file_path FROM media_items WHERE id = ?1", [id], |r| r.get::<_, String>(0)).ok().map(PathBuf::from)
}

/// The poster dialog: the chosen image is copied into `posters\` as `u-<id>-<time>` (a new name, so no stale cache).
fn pick_poster(c: &Connection, dir: &Path, id: i64) -> bool {
    let Some(src) = rfd::FileDialog::new().set_title("Poster seç").add_filter("Resim", &["jpg", "jpeg", "png", "webp"]).pick_file() else { return false };
    let ext = src.extension().map(|e| e.to_string_lossy().to_lowercase()).map(|e| if e == "jpeg" { "jpg".into() } else { e }).unwrap_or_default();
    let dst = dir.join(format!("u-{id}-{}.{ext}", now()));
    let small = std::fs::metadata(&src).is_ok_and(|m| m.len() <= 8 << 20);
    if crate::covers::poster_type(&dst.file_name().unwrap_or_default().to_string_lossy()).is_none() || !small {
        return false;
    }
    let old: Option<String> = c.query_row("SELECT poster_path FROM media_items WHERE id = ?1", [id], |r| r.get(0)).ok().flatten();
    if std::fs::create_dir_all(dir).and_then(|_| std::fs::copy(&src, &dst)).is_err() || set_poster(c, id, &dst.to_string_lossy()).is_err() {
        return false;
    }
    if let Some(old) = old.filter(|o| Path::new(o).file_name().is_some_and(|f| f.to_string_lossy().starts_with("u-"))) {
        let _ = std::fs::remove_file(old);
    }
    true
}

fn meta(c: &Connection, key: &str) -> Option<String> {
    c.query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get(0)).optional().ok().flatten()
}

/// The Library folder, read off the worker's thread (read-only).
pub fn folder(db: &Path) -> Option<PathBuf> {
    let c = Connection::open_with_flags(db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    meta(&c, "folder").map(PathBuf::from)
}

fn state(c: &Connection, folder: &Option<PathBuf>) -> String {
    let n = |q: &str| c.query_row(q, [], |r| r.get::<_, i64>(0)).unwrap_or(0);
    serde_json::json!({
        "folder": folder.as_ref().map(|f| f.to_string_lossy()),
        "count": n("SELECT count(*) FROM media_items"),
        "posters": n("SELECT count(*) FROM media_items WHERE poster_path <> ''"),
        "items": items(c),
        "vol": meta(c, "volume").and_then(|v| serde_json::from_str::<serde_json::Value>(&v).ok()),
    })
    .to_string()
}

/// Starts the library thread. `ui` receives the state (JSON) whenever it changes.
pub fn start(dir: PathBuf, ui: impl Fn(String) + Send + 'static) -> Sender<Msg> {
    let (tx, rx) = mpsc::channel();
    let me = tx.clone();
    std::thread::spawn(move || {
        let Ok(c) = open(&dir.join("library.db")) else { return };
        let mut covers = covers::Covers::new(dir.join("posters"), me.clone());
        let mut folder = meta(&c, "folder").map(PathBuf::from);
        let mut watcher = None;
        let mut pending: HashMap<PathBuf, (Instant, u64)> = HashMap::new();
        let size = |p: &Path| std::fs::metadata(p).map_or(u64::MAX, |m| m.len());
        let mut todo = vec![Msg::Op(Op::Scan)];
        loop {
            let msg = match todo.pop() {
                Some(m) => Ok(m),
                None => rx.recv_timeout(Duration::from_millis(500)),
            };
            let mut changed = false;
            match msg {
                Err(RecvTimeoutError::Disconnected) => return,
                Err(RecvTimeoutError::Timeout) => {}
                Ok(Msg::Op(Op::Pick)) => {
                    if let Some(f) = rfd::FileDialog::new().set_title("Kitaplık klasörü").pick_folder() {
                        let _ = c.execute("INSERT OR REPLACE INTO meta VALUES('folder', ?1)", [f.to_string_lossy()]);
                        folder = Some(f);
                        watcher = None;
                        todo.push(Msg::Op(Op::Scan));
                    }
                }
                Ok(Msg::Op(Op::Scan)) => {
                    if let Some(f) = &folder {
                        if watcher.is_none() {
                            let tx = me.clone();
                            watcher = notify::recommended_watcher(move |e| drop(tx.send(Msg::Fs(e)))).ok();
                            if let Some(w) = watcher.as_mut() {
                                let _ = w.watch(f, RecursiveMode::Recursive);
                            }
                        }
                        let new = sync(&c, &walk(f)).unwrap_or_default();
                        for p in new {
                            if ready(&p) { let _ = add(&c, &p); } else { pending.insert(p.clone(), (Instant::now(), size(&p))); }
                        }
                        changed = true;
                    }
                }
                Ok(Msg::State) => changed = true,
                Ok(Msg::Op(Op::Play(id) | Op::Reveal(id))) if path_of(&c, id).is_none_or(|p| !p.exists()) => todo.push(Msg::Op(Op::Scan)),
                Ok(Msg::Op(Op::Play(id))) => drop(std::process::Command::new("explorer").arg(path_of(&c, id).unwrap_or_default()).spawn()),
                Ok(Msg::Op(Op::Reveal(id))) => {
                    use std::os::windows::process::CommandExt;
                    let p = path_of(&c, id).unwrap_or_default(); // a Windows path cannot hold a quote
                    let _ = std::process::Command::new("explorer").raw_arg(format!("/select,\"{}\"", p.display())).spawn();
                }
                Ok(Msg::Op(Op::Pos(id, pos, dur))) => drop(set_pos(&c, id, pos, dur)), // no redraw while it plays
                Ok(Msg::Op(Op::Volume(vol, muted))) => drop(set_volume(&c, vol, muted)),
                Ok(Msg::Op(Op::Watched(id, on))) => changed = set_watched(&c, id, on).is_ok(),
                Ok(Msg::Op(Op::Title(id, t))) => changed = rename(&c, id, &t).is_ok(),
                Ok(Msg::Op(Op::Poster(id))) => changed = pick_poster(&c, &dir.join("posters"), id),
                Ok(Msg::Fs(Ok(e))) => {
                    for p in e.paths {
                        if !p.exists() {
                            pending.remove(&p);
                            changed |= remove(&c, &p).unwrap_or(0) > 0;
                        } else if p.is_dir() {
                            walk(&p).into_iter().for_each(|f| { pending.insert(f.clone(), (Instant::now(), size(&f))); });
                        } else if is_video(&p) {
                            pending.insert(p.clone(), (Instant::now(), size(&p)));
                        }
                    }
                }
                Ok(Msg::Fs(Err(_))) => {}
                Ok(Msg::Poster(key, found)) => changed |= covers.done(&c, &key, found),
            }
            // Half-written files wait: quiet for SETTLE at the same size, and no writer holding them.
            let settled: Vec<PathBuf> = pending.iter().filter(|(_, (t, _))| t.elapsed() >= SETTLE).map(|(p, _)| p.clone()).collect();
            for p in settled {
                let now_size = size(&p);
                if pending[&p].1 == now_size && ready(&p) {
                    pending.remove(&p);
                    changed |= add(&c, &p).unwrap_or(false);
                } else {
                    pending.insert(p, (Instant::now(), now_size));
                }
            }
            if changed {
                covers.fetch_missing(&c);
                ui(state(&c, &folder));
            }
        }
    });
    tx
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("hdfilm-lib-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(d.join("sub")).unwrap();
        d
    }

    #[test]
    fn walk_finds_videos_in_sub_folders_only() {
        let d = dir("walk");
        for f in ["a.MKV", "b.txt", "sub/c.mp4", "sub/d.srt"] {
            std::fs::write(d.join(f), b"x").unwrap();
        }
        let mut got: Vec<String> = walk(&d).iter().map(|p| p.file_name().unwrap().to_string_lossy().into()).collect();
        got.sort();
        assert_eq!(got, ["a.MKV", "c.mp4"]);
    }

    #[test]
    fn sync_adds_new_and_drops_deleted() {
        let c = open(Path::new(":memory:")).unwrap();
        let (a, b) = (PathBuf::from(r"C:\v\Dark.S01E02.mkv"), PathBuf::from(r"C:\v\Inception.2010.mp4"));
        assert_eq!(sync(&c, &[a.clone(), b.clone()]).unwrap(), [a.clone(), b.clone()]);
        add(&c, &a).unwrap();
        add(&c, &b).unwrap();
        assert!(!add(&c, &a).unwrap(), "no duplicate");
        assert!(sync(&c, &[b.clone()]).unwrap().is_empty());
        let rows: Vec<(String, Option<String>, Option<i64>)> = c
            .prepare("SELECT title, series_name, episode FROM media_items").unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).unwrap().flatten().collect();
        assert_eq!(rows, [("Inception".to_string(), None, None)]);
    }

    #[test]
    fn removing_a_folder_removes_what_was_in_it() {
        let c = open(Path::new(":memory:")).unwrap();
        for p in [r"C:\v\Show\a.S01E01.mkv", r"C:\v\Show\a.S01E02.mkv", r"C:\v\Shows2\b.mkv"] {
            add(&c, Path::new(p)).unwrap();
        }
        assert_eq!(remove(&c, Path::new(r"C:\v\Show")).unwrap(), 2);
    }

    fn db() -> Connection {
        let c = open(Path::new(":memory:")).unwrap();
        for p in [r"C:\v\Dark.S01E02.mkv", r"C:\v\Dark.S01E01.mkv", r"C:\v\Inception.2010.mp4"] {
            add(&c, Path::new(p)).unwrap();
        }
        c.execute(r"UPDATE media_items SET poster_path = 'C:\p\s-dark.jpg' WHERE series_name = 'Dark'", []).unwrap();
        c.execute("UPDATE media_items SET last_position_sec = 600, duration_sec = 3000 WHERE title = 'Inception'", []).unwrap();
        c
    }

    fn id(c: &Connection, file: &str) -> i64 {
        c.query_row("SELECT id FROM media_items WHERE file_path LIKE ?1", [format!("%{file}")], |r| r.get(0)).unwrap()
    }

    #[test]
    fn items_carry_what_the_view_needs_but_no_paths() {
        let c = db();
        let v = items(&c);
        assert!(!serde_json::Value::Array(v.clone()).to_string().contains(r"C:\\"), "no file paths");
        let ep = v.iter().find(|x| x["e"] == 1).unwrap();
        assert_eq!((&ep["t"], &ep["s"], &ep["n"], &ep["p"], &ep["w"]), (&"Dark".into(), &"Dark".into(), &1.into(), &"s-dark.jpg".into(), &false.into()));
        let film = v.iter().find(|x| x["t"] == "Inception").unwrap();
        assert_eq!((&film["s"], &film["p"], &film["pos"], &film["dur"]), (&serde_json::Value::Null, &serde_json::Value::Null, &600.0.into(), &3000.0.into()));
    }

    #[test]
    fn the_player_saves_where_it_is_on_that_episode_only() {
        let c = db();
        let e1 = id(&c, "Dark.S01E01.mkv");
        assert_eq!(set_pos(&c, e1, 125.5, 3000.0).unwrap(), 1);
        let v = items(&c);
        let ep = v.iter().find(|x| x["id"] == e1).unwrap();
        assert_eq!((&ep["pos"], &ep["dur"], &ep["x"]), (&125.5.into(), &3000.0.into(), &"mkv".into()));
        assert_eq!(v.iter().find(|x| x["e"] == 2).unwrap()["pos"], 0.0, "the other episode is untouched");
    }

    #[test]
    fn the_player_volume_is_kept_for_next_time() {
        let c = db();
        set_volume(&c, 0.35, true).unwrap();
        let s: serde_json::Value = serde_json::from_str(&state(&c, &None)).unwrap();
        assert_eq!(s["vol"], serde_json::json!([0.35, true]));
    }

    #[test]
    fn watched_on_an_episode_marks_the_whole_series() {
        let c = db();
        assert_eq!(set_watched(&c, id(&c, "Dark.S01E02.mkv"), true).unwrap(), 2);
        assert_eq!(set_watched(&c, id(&c, "Inception.2010.mp4"), true).unwrap(), 1);
        let n: i64 = c.query_row("SELECT count(*) FROM media_items WHERE watched = 1", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 3);
    }

    #[test]
    fn renaming_a_series_renames_every_episode_and_asks_for_a_new_poster() {
        let c = db();
        assert_eq!(rename(&c, id(&c, "Dark.S01E01.mkv"), "Dark (2017)").unwrap(), 2);
        let rows: Vec<(String, String, Option<String>)> = c
            .prepare("SELECT title, series_name, poster_path FROM media_items WHERE series_name IS NOT NULL").unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).unwrap().flatten().collect();
        assert_eq!(rows, [("Dark (2017)".into(), "Dark (2017)".into(), None), ("Dark (2017)".into(), "Dark (2017)".into(), None)]);
    }

    #[test]
    fn a_poster_chosen_by_hand_stays_through_a_rename() {
        let c = db();
        let film = id(&c, "Inception.2010.mp4");
        set_poster(&c, film, r"C:\p\u-3-99.png").unwrap();
        rename(&c, film, "Başlangıç").unwrap();
        let (t, p): (String, String) = c.query_row("SELECT title, poster_path FROM media_items WHERE id = ?1", [film], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!((t.as_str(), p.as_str()), ("Başlangıç", r"C:\p\u-3-99.png"));
    }

    #[test]
    fn a_file_being_written_is_not_ready() {
        let d = dir("ready");
        let p = d.join("copying.mp4");
        let f = std::fs::File::create(&p).unwrap(); // a copy in progress holds it open for writing
        assert!(!ready(&p));
        drop(f);
        assert!(ready(&p));
    }
}
