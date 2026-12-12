//! Posters for the local library: found once by name on sources that need no API key (TVMaze for series,
//! Wikipedia's page image for films and as a fallback), saved medium-sized in `posters\` so the library opens them offline at once.
use crate::library::Msg;
use rusqlite::Connection;
use std::{collections::HashSet, path::PathBuf, sync::{mpsc::Sender, Arc}, time::Duration};
use tokio::sync::Semaphore;

/// At most this many searches/downloads at once, so a slow line is not clogged.
const PARALLEL: usize = 3;
const MAX_BYTES: u64 = 2 << 20;

pub struct Covers {
    dir: PathBuf,
    tx: Sender<Msg>,
    rt: Option<tokio::runtime::Runtime>,
    client: reqwest::Client,
    gate: Arc<Semaphore>,
    busy: HashSet<String>,
}

/// TVMaze `singlesearch/shows`: the medium image (210×295).
pub fn tvmaze(json: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    https(v["image"]["medium"].as_str()?)
}

/// Wikipedia search with `pageimages`: the best page's image (for a film, its poster), at most 342 px wide.
/// Only if that page is named after it: the search also answers names it does not know, with something else.
pub fn wiki(json: &str, name: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    let page = &v["query"]["pages"][0];
    page["title"].as_str()?.to_lowercase().contains(&name.to_lowercase()).then_some(())?;
    https(page["thumbnail"]["source"].as_str()?)
}

fn https(u: &str) -> Option<String> {
    u.starts_with("https://").then(|| u.to_string())
}

/// `s:Dark` → `s-dark.jpg`, `m:Çukur` → `m-e7ukur.jpg`: only `[a-z0-9-]` reach the file system (other letters as hex).
pub fn file_name(key: &str) -> String {
    let mut s = String::new();
    for c in key.chars().flat_map(char::to_lowercase) {
        match c {
            c if c.is_ascii_alphanumeric() => s.push(c),
            c if c.is_alphanumeric() => s += &format!("{:x}", c as u32),
            _ => s.push('-'),
        }
    }
    s.truncate(80);
    format!("{s}.jpg")
}

/// Content type of a poster file the bar may load, by its name: only `[a-z0-9-]` names in `posters\`.
pub fn poster_type(name: &str) -> Option<&'static str> {
    let (stem, ext) = name.rsplit_once('.')?;
    if stem.is_empty() || !stem.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') {
        return None;
    }
    Some(match ext { "jpg" => "image/jpeg", "png" => "image/png", "webp" => "image/webp", _ => return None })
}

/// A refused or failed request (offline, rate limit 429, server error) is Err: asked again later, never stored as "none".
async fn get(client: &reqwest::Client, url: impl reqwest::IntoUrl) -> Result<reqwest::Response, ()> {
    client.get(url).send().await.and_then(|r| r.error_for_status()).map_err(drop)
}

/// Ok(None): no poster anywhere. Err: could not ask (asked again later).
async fn find(client: &reqwest::Client, key: &str) -> Result<Option<Vec<u8>>, ()> {
    let (kind, name) = key.split_once(':').unwrap_or(("m", key));
    let mut url = None;
    if kind == "s" {
        let q = reqwest::Url::parse_with_params("https://api.tvmaze.com/singlesearch/shows", &[("q", name)]).map_err(drop)?;
        let r = client.get(q).send().await.map_err(drop)?;
        if r.status() != reqwest::StatusCode::NOT_FOUND {
            url = tvmaze(&r.error_for_status().map_err(drop)?.text().await.map_err(drop)?); // 404: no such show
        }
    }
    // iTunes Search stopped returning films (2026): Wikipedia's page image is the keyless source left.
    for (lang, series) in [("en", "TV series"), ("tr", "dizi")] {
        if url.is_some() {
            break;
        }
        let term = format!("{name} {}", if kind == "s" { series } else { "film" });
        let q = reqwest::Url::parse_with_params(
            &format!("https://{lang}.wikipedia.org/w/api.php"),
            &[("action", "query"), ("generator", "search"), ("gsrsearch", &term), ("gsrlimit", "1"), ("prop", "pageimages"),
              ("piprop", "thumbnail"), ("pithumbsize", "342"), ("pilicense", "any"), ("format", "json"), ("formatversion", "2")],
        )
        .map_err(drop)?;
        url = wiki(&get(client, q).await?.text().await.map_err(drop)?, name);
    }
    let Some(url) = url else { return Ok(None) };
    let r = get(client, &url).await?;
    let image = r.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).is_some_and(|t| t.starts_with("image/"));
    if !image || r.content_length().is_some_and(|n| n > MAX_BYTES) {
        return Ok(None);
    }
    let bytes = r.bytes().await.map_err(drop)?;
    Ok((bytes.len() as u64 <= MAX_BYTES).then(|| bytes.to_vec()))
}

impl Covers {
    pub fn new(dir: PathBuf, tx: Sender<Msg>) -> Self {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().ok();
        let client = reqwest::Client::builder().timeout(Duration::from_secs(20)).user_agent(concat!("hdfilm/", env!("CARGO_PKG_VERSION"), " (desktop app)")).build().unwrap_or_default();
        Covers { dir, tx, rt, client, gate: Arc::new(Semaphore::new(PARALLEL)), busy: HashSet::new() }
    }

    /// Starts a search for every film / series that has not been asked yet (`poster_path` NULL).
    pub fn fetch_missing(&mut self, c: &Connection) {
        let Some(rt) = &self.rt else { return };
        let Ok(mut st) = c.prepare("SELECT DISTINCT series_name IS NOT NULL, title FROM media_items WHERE poster_path IS NULL") else { return };
        let keys: Vec<String> = st
            .query_map([], |r| Ok(format!("{}:{}", if r.get(0)? { "s" } else { "m" }, r.get::<_, String>(1)?)))
            .map(|rows| rows.flatten().collect())
            .unwrap_or_default();
        for key in keys {
            if !self.busy.insert(key.clone()) {
                continue;
            }
            let (client, gate, tx, path) = (self.client.clone(), self.gate.clone(), self.tx.clone(), self.dir.join(file_name(&key)));
            rt.spawn(async move {
                let Ok(_slot) = gate.acquire().await else { return };
                let found = match find(&client, &key).await {
                    Ok(Some(bytes)) => std::fs::create_dir_all(path.parent().unwrap())
                        .and_then(|_| std::fs::write(&path, bytes))
                        .map(|_| Some(path))
                        .map_err(drop),
                    other => other.map(|_| None),
                };
                let _ = tx.send(Msg::Poster(key, found));
            });
        }
    }

    /// Stores a finished search. True when rows changed.
    pub fn done(&mut self, c: &Connection, key: &str, found: Result<Option<PathBuf>, ()>) -> bool {
        self.busy.remove(key);
        let Ok(found) = found else { return false }; // offline: still NULL, tried again on the next change
        let (kind, name) = key.split_once(':').unwrap_or(("m", key));
        let poster = found.map(|p| p.to_string_lossy().into_owned()).unwrap_or_default(); // '' = none, not asked again
        c.execute(
            "UPDATE media_items SET poster_path = ?1 WHERE title = ?2 AND (series_name IS NOT NULL) = ?3 AND poster_path IS NULL",
            rusqlite::params![poster, name, kind == "s"],
        )
        .unwrap_or(0)
            > 0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tvmaze_gives_the_medium_image() {
        let j = r#"{"name":"Dark","image":{"medium":"https://static.tvmaze.com/uploads/images/medium_portrait/1/2.jpg","original":"https://x/o.jpg"}}"#;
        assert_eq!(tvmaze(j).as_deref(), Some("https://static.tvmaze.com/uploads/images/medium_portrait/1/2.jpg"));
        assert_eq!(tvmaze(r#"{"image":null}"#), None);
        assert_eq!(tvmaze(r#"{"image":{"medium":"http://plain/x.jpg"}}"#), None, "https only");
    }

    #[test]
    fn wiki_gives_the_page_image() {
        let j = r#"{"query":{"pages":[{"title":"Inception","thumbnail":{"source":"https://upload.wikimedia.org/wikipedia/en/2/2e/Inception.jpg","width":220}}]}}"#;
        assert_eq!(wiki(j, "Inception").as_deref(), Some("https://upload.wikimedia.org/wikipedia/en/2/2e/Inception.jpg"));
        assert_eq!(wiki(j, "Yeni Film"), None, "a page about something else");
        assert_eq!(wiki(r#"{"query":{"pages":[{"title":"List of Turkish television series"}]}}"#, "List"), None, "page without image");
        assert_eq!(wiki(r#"{"batchcomplete":true}"#, "x"), None, "nothing found");
    }

    #[test]
    fn only_poster_files_are_served() {
        assert_eq!(poster_type("s-dark.jpg"), Some("image/jpeg"));
        assert_eq!(poster_type("u-12-1765000000.png"), Some("image/png"));
        assert_eq!(poster_type("u-1-2.webp"), Some("image/webp"));
        for bad in ["../library.db", "..%5Clibrary.db", "a/b.jpg", "x.JPG", "x.exe", ".jpg", "s dark.jpg", r"C:\x.jpg"] {
            assert_eq!(poster_type(bad), None, "{bad}");
        }
    }

    #[test]
    fn file_names_keep_only_letters_and_digits() {
        assert_eq!(file_name("s:Dark"), "s-dark.jpg");
        assert_eq!(file_name(r"m:..\..\Windows"), "m-------windows.jpg");
        for key in ["m:Çukur", "s:Şahsiyet", "m:Kötü Ruh"] {
            assert!(poster_type(&file_name(key)).is_some(), "{key} -> {}", file_name(key));
        }
        assert_ne!(file_name("m:Çukur"), file_name("m:Şukur"), "Turkish letters stay distinct");
    }

    #[test]
    fn a_found_poster_is_shared_by_every_episode_and_none_is_not_asked_again() {
        let c = crate::library::open(std::path::Path::new(":memory:")).unwrap();
        for p in [r"C:\v\Dark.S01E01.mkv", r"C:\v\Dark.S01E02.mkv", r"C:\v\Dark.2017.mp4", r"C:\v\Nothing.mp4"] {
            crate::library::add(&c, std::path::Path::new(p)).unwrap();
        }
        let (tx, _rx) = std::sync::mpsc::channel();
        let mut covers = Covers { dir: PathBuf::new(), tx, rt: None, client: reqwest::Client::new(), gate: Arc::new(Semaphore::new(1)), busy: HashSet::new() };
        assert!(covers.done(&c, "s:Dark", Ok(Some(PathBuf::from(r"C:\p\s-dark.jpg")))));
        assert!(covers.done(&c, "m:Nothing", Ok(None)));
        assert!(!covers.done(&c, "m:Dark", Err(())), "offline changes nothing");
        let rows: Vec<(String, Option<String>)> = c
            .prepare("SELECT file_path, poster_path FROM media_items ORDER BY file_path").unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().flatten().collect();
        assert_eq!(rows, [
            (r"C:\v\Dark.2017.mp4".into(), None),
            (r"C:\v\Dark.S01E01.mkv".into(), Some(r"C:\p\s-dark.jpg".into())),
            (r"C:\v\Dark.S01E02.mkv".into(), Some(r"C:\p\s-dark.jpg".into())),
            (r"C:\v\Nothing.mp4".into(), Some(String::new())),
        ]);
    }
}
