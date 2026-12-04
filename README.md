# HDFilm Desktop

HDFilmCehennemi'yi tek tıkla açan, Rust ile yazılmış hafif bir Windows masaüstü uygulaması.
Siteyi doğrudan kendi penceresinde açar. Reklamları engeller, video için ses ve görüntü ayarları ekler.

<img src="assets/splash.png" width="160" alt="HDFilm logosu">

## Özellikler

- **Tek tık, hızlı açılış:** Windows'un kendi WebView2 motorunu kullanır. Uygulama yaklaşık 600 KB, içinde ayrı bir tarayıcı yok. Tek pencere çalışır: tekrar açınca açık olan pencere öne gelir.
- **Reklam ve izleyici engeli:** Reklam, popup reklam ve izleyici (analytics) domainleri tarayıcının kendi DNS'inde engellenir. Popup pencereler açılmaz. Rapidrame player'ındaki "VIP Sitemize Giriş" bağlantısı gizlenir. Ana pencere sitenin dışına yönlendirilemez.
- **Upscaler:** İki tür upscaler var. Hiçbiri filmin renk tonunu, doygunluğunu ya da kontrastını değiştirmez.
  - **Klasik:** Görüntüyü Catmull-Rom ile büyütür ve AMD'nin CAS yöntemine benzer bir filtreyle keskinleştirir. Her preset 480p, 720p ve 1080p için ayrı ayarlanmıştır ve oynayan çözünürlüğe göre kendini otomatik ayarlar: düşük çözünürlükte daha az keskinleştirir, daha çok temizler.
  - **AI (NVIDIA RTX):** Düşük çözünürlükte en iyi sonucu verir.

  | Preset | Ne yapar |
  |---|---|
  | Film | Doğal keskinlik, filmin dokusunu (grenini) korur |
  | Aksiyon | Hareketli sahnelerde daha keskin detay |
  | Dizi | Yayın sıkıştırmasından gelen bozulmaları temizler |
  | Animasyon | Düz renk alanlarını temizler, çizgileri belirginleştirir |
  | Eski film | Düşük kaliteli kaynaklar için güçlü gürültü temizleme |
  | AI (NVIDIA RTX) | NVIDIA'nın kendi yapay zekâ upscaler'ı (RTX Video Super Resolution). RTX ekran kartı ve NVIDIA App'te "RTX Video Süper Çözünürlük" açık olmalı. Bu modda görüntü ayarları uygulanmaz. |

- **Kalite ve veri tasarrufu:** Sitenin kendi player'ına kalite seçtirir: Otomatik, En yüksek, Dengeli (720p ve altı), Tasarruf (en az veri). Seçim hemen uygulanır (yeni kalitenin ilk parçası inince, genelde ~1 saniye). **Yalnızca birden fazla kalite sunan kaynaklarda çalışır (ör. Rapidrame).** Tek kalite sunan kaynaklarda panel bunu söyler. "Küçültünce duraklat", pencere küçültülünce videoyu durdurur ve gereksiz indirmeyi keser.
- **Canlı veri göstergesi:** Panel, player'ın gerçekten indirdiği veriyi sayar: oynayan çözünürlük, anlık Mbps, saatlik tahmin, toplam indirilen ve son 40 saniyenin grafiği. Kaliteyi değiştirince çözünürlüğün ve hızın düştüğü burada görülür.
- **Rapidrame öncelikli:** Film açılınca kaynak otomatik Rapidrame'ye geçer (birden fazla kalite sunar). Elle başka kaynak seçilebilir.
- **Açılış ekranı:** Uygulama, Windows uygulamaları gibi sitenin kendi ikonuyla açılır. Beyaz flaş yok, başlık çubuğu koyu.
- **Son izlenenler:** Her sayfada solda, son izlenen film ve diziler en yenisi üstte listelenir: afiş, dizide kaldığın bölüm ve kalan süre; izlerken canlı güncellenir. Dizilerde önceki/sonraki bölüm düğmeleri ve kaldığın bölüme kayan, açılır bir bölüm listesi vardır. Kartın üstündeki ✕ ile bir film ya da dizi listeden silinir (önce "Emin misiniz?" diye sorar). Liste kapatılınca sol kenarda bir çentik kalır. Kayıtlar `%APPDATA%\hdfilm\history.json` dosyasında saklanır.
- **Güncelleme bildirimi:** Uygulama açılışta GitHub'daki son sürüme bakar. Daha yeni bir sürüm varsa sağ üstte bildirim çıkar. "Güncelle" yeni sürümü indirir, eski exe'nin yerine yazar ve uygulamayı yeniden açar; eski dosya silinir. Exe'nin klasörüne yazılamıyorsa sürüm sayfası tarayıcıda açılır.
- **Görüntü:** Sahte HDR, parlaklık, kontrast ve doygunluk.
- **Ses:** %400'e kadar ses yükseltme. Ses dengeleyici (compressor) sesin patlamasını önler.
- **Oynatma hızı:** %50 ile %300 arası.
- **Tam ekran:** Player'ın tam ekran düğmesi pencereyi de tam ekran yapar. F11 her zaman çalışır.
- **Akıllı ayarlar düğmesi:** Video oynarken sağ kenarda ince bir çentiğe dönüşür. Üzerine gelince açılır. Tam ekranda da kullanılabilir.
- **Yenile düğmesi:** Sol üst köşede. Player takıldığında sayfayı hızlıca yeniler.
- **Düşük RAM:** Önceki sayfa bellekte tutulmaz. Pencere küçültülünce WebView düşük bellek moduna geçer.

## Kısayollar

| Tuş | İşlev |
|---|---|
| F2 | Ayarlar panelini aç/kapat |
| F11 | Tam ekran |
| F5 | Sayfayı yenile |

Panel, dışında herhangi bir yere tıklayınca kapanır. Ayarlar `%APPDATA%\hdfilm\settings.txt` dosyasında, tarayıcı verileri (çerezler, önbellek) `%LOCALAPPDATA%\hdfilm` klasöründe saklanır; exe'nin yanına klasör açılmaz.

## Kurulum

### Hazır sürüm

[Releases](../../releases) sayfasından `hdfilm.exe` dosyasını indirip çalıştırın. Kurulum gerekmez.

Gereksinim: Windows 10/11 ve Microsoft Edge WebView2 Runtime (Windows 11'de hazır gelir).

### Kaynaktan derleme

```powershell
git clone https://github.com/Coyloe/hdfilm.git
cd hdfilm
cargo build --release
```

Çıktı: `target\release\hdfilm.exe`

## Yapı

| Dosya | İçerik |
|---|---|
| `src/main.rs` | Pencere, WebView2, reklam engeli, tam ekran, ayarların kaydı |
| `src/inject.js` | Sayfaya enjekte edilen ayarlar paneli, upscaler (WebGL), ses işleme, kalite ve canlı veri ölçümü |
| `src/panel.css` | Ayarlar panelinin stili |
| `src/upscale.js` | Klasik upscaler (WebGL) |
| `build.rs` | Uygulama ikonunu exe'ye gömer |

## Notlar

- Upscaler, ses yükseltme ve ses dengeleyici yalnızca player videoyu engelsiz yüklediğinde çalışır. Video başka bir sunucudan izinsiz yükleniyorsa bu özellikler kendini kapatır ve video normal oynar.
- Videonun geç açılması genelde sitenin video sunucularından (CDN) kaynaklanır. Takılırsa ↻ ile yenileyin.

Bu proje resmi değildir ve site ile bir bağlantısı yoktur.
