# Spec: Mini oynatıcı (uygulama içi PiP), oynatıcı simgeleri, Apple tarzı ayarlar — V1

Status: implemented

## Objective
Resim içinde resim, uygulamanın kendi penceresi olsun: görev çubuğunda ayrı "Resim içinde resim" uygulaması,
yabancı logo ve kaybolmayan alan adı yazısı olmasın. Oynatıcı kontrol çubuğundaki simgeler birbirine uysun.
Ayarlar paneli Apple (iOS/macOS Ayarlar) gibi sade ve premium görünsün, kaydırınca akıcı davransın.

## Requirements / Success Criteria
1. **Simgeler**
   - Bizim eklediğimiz büyük, çerçeveli PiP tuşu kalkar. Kontrol çubuğunda tek PiP tuşu kalır: JW Player'ın kendi tuşu.
2. **Mini oynatıcı**
   - JW'nin PiP tuşu Chromium'un ayrı penceresini açmaz; uygulama penceresi küçük (480×270), kenarlıksız,
     her zaman üstte, ekranın sağ altında bir oynatıcıya dönüşür. Yalnızca video görünür.
   - Görev çubuğunda tek düğme kalır (HDFilm adı ve simgesi). Alan adı yazısı yok.
   - Üst kenara gelince ince bir şerit çıkar: şeritten sürükleyerek pencere taşınır, "Uygulamaya dön" tuşu ve
     şerite çift tıklama eski boyuta döndürür. PiP tuşuna tekrar basmak da döndürür.
   - Dönünce pencere eski konum/boyutuna (veya tam ekran kaplamaya) geri gelir, video kesilmeden oynar.
3. **Ayarlar paneli**
   - Gruplanmış kartlar (başlık kartın üstünde küçük gri), 44 px satırlar, ince ayraçlar.
   - iOS anahtarları, kayan seçimli segment kontrol, iOS kaydırıcıları, Upscaler için onay işaretli liste.
   - Büyük "Ayarlar" başlığı kaydırınca küçülür, başlık çubuğu buzlu cama döner (scroll-driven animation).
   - Açılışta yay eğrili ölçek+kayma; azaltılmış harekette animasyon yok. Tüm ayarlar eskisi gibi çalışır.

## Tech / Structure
- `src/watch.js`: PiP tuşu yakalama (çerçeve), mini mod (üst sayfa: CSS, şerit, ipc).
- `src/main.rs`: `mini:1` / `mini:0` / `drag` IPC; pencere durumunu saklayıp geri yükleme.
- `src/panel.css`: yeni panel görünümü. `src/inject.js`: panel iskeletinde küçük değişiklik (500 satır sınırı).

## Commands
- `node --test tests/`, `cargo test --release && cargo build --release`

## Boundaries
- Always: sayfadan gelen IPC'yi sabit komutlarla sınırla (adres/boyut sayfadan alınmaz).
- Never: sitenin oynatıcısını değiştirmek (yalnızca PiP tıklaması yakalanır), yeni bağımlılık.

## Out of Scope (Deferred)
- Mini pencereyi kenarından boyutlandırma (sabit 480×270; şimdilik sürükleme yeterli).
- İkinci monitörde görev çubuğu konumunu okumak (alt kenardan sabit pay bırakılır).

## Plan / Tasks
- [x] T1 Bizim PiP tuşunu kaldır, JW PiP tıklamasını yakala → üst sayfaya haber ver.
- [x] T2 Rust: mini/geri dön/sürükle. Üst sayfa: mini CSS + şerit.
- [x] T3 Ayarlar paneli yeniden tasarım.
- [x] Checkpoint: testler, build, gerçek uygulamada mini mod + panel ekran görüntüleri.
