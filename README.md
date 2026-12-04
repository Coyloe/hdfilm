# HDFilm Desktop

HDFilmCehennemi'yi tek tıkla açan, Rust ile yazılmış hafif bir Windows masaüstü uygulaması.
Siteyi doğrudan kendi penceresinde açar. Reklamları engeller, video için ses ve görüntü ayarları ekler.

![Ayarlar paneli](docs/ayarlar.png)

## Özellikler

- **Tek tık, hızlı açılış:** Windows'un kendi WebView2 motorunu kullanır. Uygulama yaklaşık 600 KB, içinde ayrı bir tarayıcı yok.
- **Reklam ve izleyici engeli:** Reklam, popup reklam ve izleyici (analytics) domainleri tarayıcının kendi DNS'inde engellenir. Popup pencereler açılmaz. Ana pencere sitenin dışına yönlendirilemez.
- **Upscaler:** İki tür upscaler var. Hiçbiri filmin renk tonunu, doygunluğunu ya da kontrastını değiştirmez.
  - **Klasik:** Görüntüyü Catmull-Rom ile büyütür ve AMD'nin CAS yöntemine benzer bir filtreyle keskinleştirir. Her preset 480p, 720p ve 1080p için ayrı ayarlanmıştır ve oynayan çözünürlüğe göre kendini otomatik ayarlar: düşük çözünürlükte daha az keskinleştirir, daha çok temizler.
  - **AI:** Yapay zekâ ile 2 kat büyütür. Düşük çözünürlükte en iyi sonucu verir.

  | Preset | Ne yapar |
  |---|---|
  | Film | Doğal keskinlik, filmin dokusunu (grenini) korur |
  | Aksiyon | Hareketli sahnelerde daha keskin detay |
  | Dizi | Yayın sıkıştırmasından gelen bozulmaları temizler |
  | Animasyon | Düz renk alanlarını temizler, çizgileri belirginleştirir |
  | Eski film | Düşük kaliteli kaynaklar için güçlü gürültü temizleme |
  | AI (NVIDIA RTX) | NVIDIA'nın kendi yapay zekâ upscaler'ı (RTX Video Super Resolution). RTX ekran kartı ve NVIDIA App'te "RTX Video Süper Çözünürlük" açık olmalı. Bu modda görüntü ayarları uygulanmaz. |
  | AI (tüm kartlar) | [WebSR](https://github.com/sb2702/websr) yapay zekâ modeli (WebGPU). Her ekran kartında çalışır. Kart yetişemezse önce işlediği görüntüyü küçültür, yine yetişemezse kendini kapatır. |

- **Kalite ve veri tasarrufu:** Sitenin kendi player'ına kalite seçtirir: Otomatik, En yüksek, Dengeli (720p ve altı), Tasarruf (en az veri). Seçim ~2 saniyede uygulanır. **Yalnızca birden fazla kalite sunan kaynaklarda çalışır (ör. Rapidrame).** Tek kalite sunan kaynaklarda panel bunu söyler. "Küçültünce duraklat", pencere küçültülünce videoyu durdurur ve gereksiz indirmeyi keser.
- **Canlı veri göstergesi:** Panel, player'ın gerçekten indirdiği veriyi sayar: oynayan çözünürlük, anlık Mbps, saatlik tahmin, toplam indirilen ve son 40 saniyenin grafiği. Kaliteyi değiştirince çözünürlüğün ve hızın düştüğü burada görülür.
- **Rapidrame öncelikli:** Film açılınca kaynak otomatik Rapidrame'ye geçer (birden fazla kalite sunar). Elle başka kaynak seçilebilir.
- **Açılış ekranı:** Uygulama site gibi değil, kendi yükleme ekranıyla açılır. Beyaz flaş yok, başlık çubuğu koyu.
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

Panel, dışında herhangi bir yere tıklayınca kapanır. Ayarlar `%APPDATA%\hdfilm\settings.txt` dosyasında saklanır.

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
| `src/upscale.js` | Klasik upscaler (WebGL) ve AI upscaler (WebSR) |
| `vendor/websr/` | WebSR kütüphanesi ve model ağırlıkları (MIT, sb2702/websr v0.1.1) |
| `build.rs` | Uygulama ikonunu exe'ye gömer |

## Notlar

- Upscaler, ses yükseltme ve ses dengeleyici yalnızca player videoyu engelsiz yüklediğinde çalışır. Video başka bir sunucudan izinsiz yükleniyorsa bu özellikler kendini kapatır ve video normal oynar.
- Videonun geç açılması genelde sitenin video sunucularından (CDN) kaynaklanır. Takılırsa ↻ ile yenileyin.

AI upscaler [WebSR](https://github.com/sb2702/websr) (MIT, Sam Bhattacharyya) kullanır.

Bu proje resmi değildir ve site ile bir bağlantısı yoktur.
