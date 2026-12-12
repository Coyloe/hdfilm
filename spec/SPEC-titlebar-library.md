# Spec: Özel üst bar ve Kitaplık — V1

Status: implemented

## Objective
Windows'un klasik başlık çubuğu yerine uygulamanın koyu/turuncu temasında kendi üst barı olsun: sürükleme alanı,
küçült / büyüt / kapat tuşları ve tek tıkla boş bir **Kitaplık** görünümüne geçen tuş.

## Zaten var (dokunulmaz)
- Reklam/izleyici engeli: tarayıcının kendi DNS'inde (`--host-resolver-rules`), bağlantı kurulmadan. adblock crate gerekmez.
- `--disable-background-networking`, `--disable-component-update`, `--disable-sync`; kalıcı disk önbelleği (profil `%LOCALAPPDATA%\hdfilm`).
- Rust tarafında HTTP istemcisi yok: tek istek (güncelleme indirme) Windows'un `curl.exe`'si ile. Sayfa istekleri WebView2'nin
  ağ katmanında (HTTP/2-3, brotli, bağlantı havuzu). reqwest eklenmez.
- `[profile.release]`: `lto = true`, `codegen-units = 1`, `strip = true` (+ `opt-level = 3`, `panic = "abort"`).
- Fareyle üstünde durulan linkin sayfası önceden yüklenir (kullanıcı isteği, yalnızca HTML). Kalır.

## Requirements / Success Criteria
1. Pencere kenarlıksız; Windows 11 gölgesi ve kenardan boyutlandırma çalışır (üst kenar dahil).
2. Üstte 32 px bar: solda ikon + "HDFilm" + "Kitaplık" tuşu, sağda küçült / büyüt-geri al / kapat (Windows simgeleri,
   kapat üstüne gelince kırmızı). Boş alandan sürüklenir, çift tıklayınca büyür / geri alır.
3. Kitaplık tuşu siteyi gizleyip boş bir "Kitaplık" görünümü açar; tekrar basınca (veya Esc) siteye döner, video kaldığı yerde.
4. Tam ekranda (F11, oynatıcı) ve mini oynatıcıda bar görünmez; site tüm pencereyi kaplar.
5. Bar sitenin içine eklenmez: ayrı küçük bir WebView. Site sayfaları değişse de bar yerinde kalır.
6. Açılış ikonu sitenin açılış ekranıyla yine aynı yerde (site 32 px aşağıda başlar).

## Tech / Structure
- `src/titlebar.rs`: bar WebView'i, komut ayrıştırma (sabit komutlar), yerleşim hesabı (test edilir).
- `src/titlebar.html`: bar + boş Kitaplık görünümü.
- `src/main.rs`: kenarlıksız pencere, site WebView'i alt kısma, olaylar. `src/splash.rs`: ikon konumuna bar payı.

## Boundaries
- Always: bar'dan gelen IPC'yi sabit komut listesiyle sınırla; sitenin IPC'si bar komutlarını çalıştıramaz.
- Never: yeni bağımlılık, sitenin sayfasına bar enjekte etmek.

## Out of Scope (Deferred)
- Kitaplık içeriği (indirilen / yerel dosyalar): şimdilik boş görünüm.
- Windows 11 "Snap layouts" menüsü (büyüt tuşunun üstüne gelince): özel tuşta çıkmaz.

## Plan / Tasks
- [x] T1 `titlebar.rs` yerleşim + komut testleri (kırmızı → yeşil).
- [x] T2 Bar HTML + WebView, kenarlıksız pencere, olaylar, mini/tam ekran/Kitaplık.
- [x] Checkpoint: testler, build, gerçek uygulamada ekran görüntüsü (bar, Kitaplık, büyüt/küçült, tam ekran, mini).
