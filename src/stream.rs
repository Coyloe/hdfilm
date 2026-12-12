//! Local videos for the Library player: `http://hdx.localhost/v/<id>` read in chunks by `Range` (never the whole file
//! in RAM), and the subtitle that sits next to the video.
use std::{
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
};
use wry::http::Response;

/// Bytes per answer: the player asks again for the next part as it plays.
const CHUNK: u64 = 2 << 20;
const MAX_SUBTITLE: u64 = 5 << 20;

/// (first, last) byte to send for a `Range` header (none: from the start), at most one chunk. None: not satisfiable.
pub fn range(header: Option<&str>, len: u64) -> Option<(u64, u64)> {
    let last = len.checked_sub(1)?;
    let (start, end) = match header {
        None => (0, last),
        Some(h) => {
            let spec = h.strip_prefix("bytes=")?;
            if spec.contains(',') {
                return None; // several ranges at once: media players never ask for that
            }
            match spec.split_once('-')? {
                ("", n) => (len.saturating_sub(n.parse::<u64>().ok().filter(|&n| n > 0)?), last),
                (a, "") => (a.parse().ok()?, last),
                (a, b) => (a.parse().ok()?, b.parse::<u64>().ok()?.min(last)),
            }
        }
    };
    (start <= end).then(|| (start, end.min(start + CHUNK - 1)))
}

pub fn video_type(p: &Path) -> &'static str {
    match p.extension().map(|e| e.to_string_lossy().to_lowercase()).as_deref() {
        Some("mp4" | "m4v") => "video/mp4",
        Some("webm") => "video/webm",
        Some("mkv") => "video/x-matroska",
        _ => "application/octet-stream",
    }
}

fn empty(status: u16) -> Response<Vec<u8>> {
    Response::builder().status(status).body(Vec::new()).unwrap_or_default()
}

/// One chunk of the file: seek, read just those bytes.
pub fn serve(path: &Path, header: Option<&str>) -> Response<Vec<u8>> {
    let Ok(mut f) = std::fs::File::open(path) else { return empty(404) };
    let len = f.metadata().map_or(0, |m| m.len());
    let Some((start, end)) = range(header, len) else {
        return Response::builder().status(416).header("Content-Range", format!("bytes */{len}")).body(Vec::new()).unwrap_or_default();
    };
    let mut buf = vec![0; (end - start + 1) as usize];
    if f.seek(SeekFrom::Start(start)).and_then(|_| f.read_exact(&mut buf)).is_err() {
        return empty(500);
    }
    Response::builder()
        .status(206)
        .header("Content-Type", video_type(path))
        .header("Accept-Ranges", "bytes")
        .header("Content-Range", format!("bytes {start}-{end}/{len}"))
        .header("Content-Length", buf.len())
        .body(buf)
        .unwrap_or_default()
}

/// `<same name>.srt` or `.vtt` beside the video (the file system ignores case), as bytes: the page decodes it.
pub fn subtitle(video: &Path) -> Option<Vec<u8>> {
    ["srt", "vtt"].iter().map(|e| video.with_extension(e)).find(|p| p.is_file()).and_then(|p| {
        (std::fs::metadata(&p).ok()?.len() <= MAX_SUBTITLE).then(|| std::fs::read(p).ok()).flatten()
    })
}

/// A library file by id, read-only (the library thread may be writing: WAL lets both go on).
fn file_of(db: &Path, id: &str) -> Option<PathBuf> {
    let c = rusqlite::Connection::open_with_flags(db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    c.query_row("SELECT file_path FROM media_items WHERE id = ?1", [id.parse::<i64>().ok()?], |r| r.get::<_, String>(0)).ok().map(PathBuf::from)
}

/// Everything the bar's `hdx` protocol serves: `/v/<id>` video, `/sub/<id>` subtitle, `/<file>` poster.
pub fn route(posters: &Path, path: &str, range_header: Option<&str>) -> Response<Vec<u8>> {
    let db = posters.with_file_name("library.db");
    if let Some(id) = path.strip_prefix("/v/") {
        return file_of(&db, id).map_or_else(|| empty(404), |f| serve(&f, range_header));
    }
    if let Some(id) = path.strip_prefix("/sub/") {
        return match file_of(&db, id).and_then(|f| subtitle(&f)) {
            Some(text) => Response::builder().header("Access-Control-Allow-Origin", "*").body(text).unwrap_or_default(),
            None => Response::builder().status(404).header("Access-Control-Allow-Origin", "*").body(Vec::new()).unwrap_or_default(),
        };
    }
    let name = path.trim_start_matches('/');
    match crate::covers::poster_type(name).and_then(|t| Some((t, std::fs::read(posters.join(name)).ok()?))) {
        Some((t, bytes)) => Response::builder().header("Content-Type", t).header("Cache-Control", "max-age=86400").body(bytes).unwrap_or_default(),
        None => empty(404),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MB2: u64 = 2 << 20;

    #[test]
    fn ranges_are_read_in_chunks() {
        assert_eq!(range(Some("bytes=0-"), 10 * MB2), Some((0, MB2 - 1)), "open end: one chunk");
        assert_eq!(range(None, 10 * MB2), Some((0, MB2 - 1)), "no header: the first chunk");
        assert_eq!(range(Some("bytes=100-199"), 1000), Some((100, 199)));
        assert_eq!(range(Some("bytes=500-"), 1000), Some((500, 999)));
        assert_eq!(range(Some("bytes=-100"), 1000), Some((900, 999)), "the last 100 bytes");
        assert_eq!(range(Some("bytes=900-5000"), 1000), Some((900, 999)), "end past the file");
    }

    #[test]
    fn bad_ranges_are_refused() {
        for bad in ["bytes=1000-", "bytes=5-2", "bytes=abc", "items=0-1", "bytes=0-1,5-9", "bytes=-0"] {
            assert_eq!(range(Some(bad), 1000), None, "{bad}");
        }
        assert_eq!(range(None, 0), None, "empty file");
    }

    #[test]
    fn video_types_by_extension() {
        assert_eq!(video_type(Path::new(r"C:\v\a.MP4")), "video/mp4");
        assert_eq!(video_type(Path::new("a.webm")), "video/webm");
        assert_eq!(video_type(Path::new("a.mkv")), "video/x-matroska");
    }

    fn dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("hdfilm-stream-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn a_range_answer_holds_only_its_chunk() {
        let d = dir("serve");
        let p = d.join("big.mp4");
        let data: Vec<u8> = (0..3 * (1u32 << 20)).map(|i| (i % 251) as u8).collect();
        std::fs::write(&p, &data).unwrap();
        let r = serve(&p, Some("bytes=0-"));
        assert_eq!(r.status(), 206);
        assert_eq!(r.headers()["Content-Range"], format!("bytes 0-{}/{}", MB2 - 1, data.len()));
        assert_eq!(r.headers()["Accept-Ranges"], "bytes");
        assert_eq!(r.body().len() as u64, MB2);
        let r = serve(&p, Some("bytes=3000000-3000009"));
        assert_eq!(r.body(), &data[3000000..3000010]);
        assert_eq!(serve(&p, Some("bytes=99999999-")).status(), 416);
        assert_eq!(serve(&d.join("gone.mp4"), None).status(), 404);
    }

    #[test]
    fn the_subtitle_next_to_the_video_is_found() {
        let d = dir("sub");
        std::fs::write(d.join("Dark.S01E01.mkv"), b"x").unwrap();
        std::fs::write(d.join("Dark.S01E01.SRT"), b"1\n00:00:01,000 --> 00:00:02,000\nMerhaba\n").unwrap();
        std::fs::write(d.join("Other.vtt"), b"WEBVTT").unwrap();
        assert_eq!(subtitle(&d.join("Dark.S01E01.mkv")).as_deref(), Some(&b"1\n00:00:01,000 --> 00:00:02,000\nMerhaba\n"[..]));
        assert_eq!(subtitle(&d.join("Nothing.mkv")), None);
    }
}
