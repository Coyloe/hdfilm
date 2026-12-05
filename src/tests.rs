// Unit tests of main.rs (a child module: it sees main's private items).
use super::*;

#[test]
fn nav_filter() {
    assert!(allowed("https://www.hdfilmcehennemi.nl/film/x"));
    assert!(!allowed("https://ads.example.com/"));
}

#[test]
fn settings_clamped() {
    assert_eq!(parse_settings(""), "100,0,100,100,100,100,0,0,0,0");
    assert_eq!(parse_settings("999,5,10,120,abc,75,1,9,7,1"), "400,1,50,120,100,75,1,6,3,1");
    assert_eq!(parse_settings("1);alert(1"), "100,0,100,100,100,100,0,0,0,0");
}

#[test]
fn history_is_a_string_literal() {
    assert_eq!(js_string(r#"[{"t":"a\b"}]"#), r#""[{\"t\":\"a\\b\"}]""#);
    // a hostile file cannot close the literal or break the line
    assert_eq!(js_string("\");alert(1)//\n\u{2028}</"), r#""\");alert(1)//\u000a\u2028\u003c/""#);
}

fn temp(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("hdfilm-test-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d.join("history.json")
}

#[test]
fn history_save_replaces_whole_file() {
    let f = temp("save");
    write_atomic(&f, r#"[{"p":"/a/"}]"#).unwrap();
    write_atomic(&f, r#"[{"p":"/b/"}]"#).unwrap();
    assert_eq!(std::fs::read_to_string(&f).unwrap(), r#"[{"p":"/b/"}]"#);
    assert!(!PathBuf::from(format!("{}.tmp", f.display())).exists());
}

#[test]
fn history_cut_short_falls_back_to_backup() {
    let f = temp("cut");
    std::fs::write(&f, r#"[{"p":"/a/"},{"p":"/b/"}]"#).unwrap();
    assert_eq!(load_history(&f), r#"[{"p":"/a/"},{"p":"/b/"}]"#); // good file: kept as the backup too
    std::fs::write(&f, r#"[{"p":"/a/"},{"p"#).unwrap(); // killed mid-write (reboot)
    assert_eq!(load_history(&f), r#"[{"p":"/a/"},{"p":"/b/"}]"#);
    std::fs::write(&f, "").unwrap(); // truncated to nothing
    assert_eq!(load_history(&f), r#"[{"p":"/a/"},{"p":"/b/"}]"#);
    std::fs::remove_file(&f).unwrap(); // gone
    assert_eq!(load_history(&f), r#"[{"p":"/a/"},{"p":"/b/"}]"#);
}

#[test]
fn history_emptied_by_user_stays_empty() {
    let f = temp("empty");
    std::fs::write(&f, r#"[{"p":"/a/"}]"#).unwrap();
    load_history(&f);
    std::fs::write(&f, "[]").unwrap(); // every entry deleted on purpose
    assert_eq!(load_history(&f), "[]");
}

#[test]
fn block_rules() {
    let a = browser_args();
    assert!(a.contains("MAP *.doubleclick.net ~NOTFOUND"));
    assert!(!a.contains("hdfilmcehennemi"));
}
