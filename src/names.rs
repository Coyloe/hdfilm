//! Video file name -> title, year, and season/episode for series.
use regex::Regex;
use std::sync::LazyLock;

#[derive(Debug, PartialEq, Default)]
pub struct Parsed {
    pub title: String,
    pub year: Option<u16>,
    /// (season, episode): a series episode; None: a film.
    pub episode: Option<(u16, u16)>,
}

/// `stem`: the file name without its extension.
pub fn parse(stem: &str) -> Parsed {
    // [group] / {group}: never part of the name.
    static GROUP: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\[[^\]]*\]|\{[^}]*\}").unwrap());
    static EPISODE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(concat!(
            r"(?i)\bS(\d{1,2})\s*E(\d{1,3})\b",                       // S01E02
            r"|\b(\d{1,2})x(\d{1,3})\b",                               // 1x02
            r"|\bSezon\s*(\d{1,2})\s*B[öo]l[üu]m\s*(\d{1,3})\b",        // Sezon 1 Bölüm 2
            r"|\b(\d{1,2})\s*Sezon\s*(\d{1,3})\s*B[öo]l[üu]m\b",        // 1. Sezon 2. Bölüm (dots are spaces by now)
        ))
        .unwrap()
    });
    static YEAR: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\b(19\d{2}|20\d{2})\b").unwrap());
    // Release tags: everything from the first one on (the group's "-NAME" included) is dropped.
    static TAG: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(concat!(
            r"(?i)\b(2160p|1080p|720p|576p|480p|4k|uhd|blu-?ray|brrip|bdrip|web-?dl|web-?rip|hdtv|dvdrip|hdrip|",
            r"x26[45]|h\s?26[45]|hevc|avc|hdr10|hdr|10bit|aac|ac3|dts|ddp?5|atmos|nf|amzn|dsnp|remux|proper|repack|",
            r"extended|unrated|internal|multi|tr|dual|dublaj|altyaz[ıi]l?[ıi]?|türkçe|turkce)\b",
        ))
        .unwrap()
    });
    let s: String = GROUP.replace_all(stem, " ").chars().map(|c| if ".()_".contains(c) { ' ' } else { c }).collect();
    let ep = EPISODE.captures(&s).map(|c| {
        let n: Vec<u16> = c.iter().skip(1).flatten().map(|m| m.as_str().parse().unwrap_or(0)).collect();
        (c.get(0).unwrap().start(), (n[0], n[1]))
    });
    // A year at the very start is the title itself ("1917").
    let year = YEAR.find_iter(&s).find(|m| s[..m.start()].trim() != "");
    let tag = TAG.find_iter(&s).find(|m| s[..m.start()].trim() != "");
    let end = [ep.map(|e| e.0), year.map(|m| m.start()), tag.map(|m| m.start())].into_iter().flatten().min().unwrap_or(s.len());
    let title = s[..end].split_whitespace().collect::<Vec<_>>().join(" ").trim_end_matches([' ', '-']).to_string();
    Parsed { title, year: year.and_then(|m| m.as_str().parse().ok()), episode: ep.map(|e| e.1) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn film(title: &str, year: Option<u16>) -> Parsed {
        Parsed { title: title.into(), year, episode: None }
    }
    fn ep(title: &str, s: u16, e: u16) -> Parsed {
        Parsed { title: title.into(), year: None, episode: Some((s, e)) }
    }

    #[test]
    fn film_with_release_tags() {
        assert_eq!(parse("The.Dog.Stars.2026.1080p.WEB-DL.x264-RARBG"), film("The Dog Stars", Some(2026)));
        assert_eq!(parse("Evil_Dead_Burn_2026_720p_BluRay_x265_HDR"), film("Evil Dead Burn", Some(2026)));
    }

    #[test]
    fn group_in_brackets_and_turkish_tags() {
        assert_eq!(parse("[YTS] Kötü Ruh (2026) TR Dual 1080p"), film("Kötü Ruh", Some(2026)));
        assert_eq!(parse("Odyssey.Türkçe.Dublaj.WEBRip"), film("Odyssey", None));
    }

    #[test]
    fn a_year_as_the_title_stays_the_title() {
        assert_eq!(parse("1917.2019.2160p.HDR"), film("1917", Some(2019)));
    }

    #[test]
    fn series_patterns() {
        assert_eq!(parse("Breaking.Bad.S01E02.720p.HDTV.x264"), ep("Breaking Bad", 1, 2));
        assert_eq!(parse("the_mentalist_3x13_dual"), ep("the mentalist", 3, 13));
        assert_eq!(parse("Teror Sezon 2 Bölüm 6"), ep("Teror", 2, 6));
        assert_eq!(parse("The Mentalist 1. Sezon 10. Bölüm"), ep("The Mentalist", 1, 10));
    }

    #[test]
    fn series_with_year_keeps_the_episode() {
        let p = parse("Dark.2017.S02E05.1080p.NF.WEB-DL");
        assert_eq!((p.title.as_str(), p.year, p.episode), ("Dark", Some(2017), Some((2, 5))));
    }

    #[test]
    fn plain_name() {
        assert_eq!(parse("Inception"), film("Inception", None));
    }
}
