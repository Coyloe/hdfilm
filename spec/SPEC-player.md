# Spec: Kitaplık oynatıcısı — V1

Status: implemented

## Objective
Kitaplıktaki yerel videoları uygulamanın içinde, temaya uygun bir oynatıcıda açmak: düşük RAM ile akış, sonraki bölüm,
ses/altyazı seçimi, kısayollar ve kaldığı yerden devam.

## Karar: HTML5 `<video>` + Range akışı (libmpv değil)
WebView2 (Chromium) MP4 (H.264/HEVC, AAC), WebM (VP9/AV1, Opus) ve çoğu MKV'yi (H.264/VP9 + AAC/Opus) GPU'da çözer
(donanım hızlandırma varsayılan açık). libmpv ~100 MB DLL, ayrı bir yerel pencere ve wry ile katman sorunları getirir.
Çalmayan dosya (AVI, AC3/DTS sesli MKV gibi) tek tuşla Windows'un varsayılan oynatıcısında açılır.

## Requirements / Success Criteria
1. **Akış:** `http://hdx.localhost/v/<id>` dosyayı `Range` ile 2 MB'lık parçalar halinde okur (`206 Partial Content`,
   `Content-Range`, `Accept-Ranges`); dosya RAM'e komple yüklenmez. Geçersiz aralık → 416. Yalnızca veritabanındaki id'ler.
2. **Kontroller:** oynat/durdur, ilerleme çubuğu (tampon göstergesiyle), süre, ses + sessiz, tam ekran, geri (Kitaplık),
   "Harici oynatıcıda aç". Fare durunca 2.5 sn sonra kontroller gizlenir.
3. **Sonraki bölüm:** dizide kütüphanede sonraki bölüm varsa ilerleme çubuğunun hemen altında "Sonraki Bölüm" tuşu; anında geçer.
4. **Ses:** son ses seviyesi ve sessiz durumu hatırlanır (veritabanının `meta` tablosunda: bar sayfası `about:blank`, `localStorage` yok). Birden çok ses kanalı varsa ses kanalı seçici
   (`--enable-blink-features=AudioVideoTracks`).
5. **Altyazı:** videoyla aynı adlı `.srt`/`.vtt` otomatik yüklenir (`/sub/<id>`); SRT bellekte VTT'ye çevrilir, UTF-8 değilse
   Windows-1254 okunur. "Dosyadan yükle…" ile elle seçilir. Altyazı kapatılabilir.
6. **Kısayollar:** Space oynat/durdur, ←/→ 10 sn, ↑/↓ ses %5, F tam ekran, M sessiz, Esc tam ekrandan çık (tam ekran
   değilse oynatıcıyı kapatır).
7. **Devam:** oynarken 5 sn'de bir, durunca ve kapanınca `last_position_sec` ve `duration_sec` kaydedilir; açılınca oradan
   başlar (sona %5'ten yakınsa baştan). Kitaplık ızgarasındaki ilerleme çubuğu bu veriyle dolar.

## Tech / Structure
- `src/stream.rs`: Range ayrıştırma, parça okuma, altyazı bulma (testli).
- `src/titlebar.rs`: `hdx` protokolüne `/v/` ve `/sub/`; IPC `pfs:0|1`, `item:pos:<id>:<sn>:<süre>`.
- `src/library.rs`: `set_pos`, öğelere uzantı (`x`).
- `src/player.js`: SRT→VTT, sonraki bölüm, başlama noktası, süre biçimi (saf, `tests/player.test.mjs`) + oynatıcı arayüzü.
- `src/main.rs`: oynatıcı tam ekranı (pencere tam ekran, bar WebView'i tüm pencere).

## Boundaries
- Always: id sayısal ve veritabanında; konum/süre sonlu ve 0..10⁶; altyazı yalnızca videonun yanından, en çok 5 MB.
- Never: dosyayı komple belleğe almak; arayüze dosya yolu göndermek; video dosyasına yazmak.

## Out of Scope (Deferred)
- libmpv / AC3-DTS ses çözme; altyazı biçimlendirme ayarları; oynatma hızı; bölüm sonunda otomatik geçiş.

## Plan / Tasks
- [x] T1 Rust: Range/altyazı/IPC testleri → kod; protokol; konum kaydı.
- [x] T2 JS: yardımcı testleri → kod.
- [x] T3 Oynatıcı arayüzü, kısayollar, tam ekran.
- [x] Checkpoint: testler, build, gerçek videoyla deneme, veri geri yükleme.
