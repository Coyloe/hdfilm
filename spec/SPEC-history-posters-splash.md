# Spec Delta: Kalıcı geçmiş, hızlı posterler, akıcı açılış, mini oynatıcı rötuşları

Status: implemented

## Objective
Son izlenenler uygulama kapanınca ya da bilgisayar yeniden başlayınca kaybolmasın. Posterler her girişte ve
kaydırınca geç gelmesin. Açılış ekranı takılıp yanıp sönmesin. Mini oynatıcıda sitenin "Yardım"/"İndir"
butonları görünmesin, tuşun adı "Videoyu küçült" olsun.

## Current Behavior (bulgular)
- history.json `fs::write` ile yazılıyordu: önce dosyayı boşaltır. Sayfa kapanışta (pagehide) kaydederken
  Windows uygulamayı öldürürse dosya boş/yarım kalır; WebView'in localStorage'ı da temiz kapanmazsa kaybolur.
- Site posterleri `Pragma: no-cache` ile gönderiyor: tarayıcı her posteri her sayfada sunucuya soruyor (304) ya da
  baştan indiriyor (200), ayrıca sitenin lazy loader'ı yüklemeyi ~1.5 sn geç başlatıyor.
- Açılış ekranı DOMContentLoaded'da yeniden ekleniyordu: animasyonu baştan başlıyor (logo yanıp sönüyor);
  halka animasyonu (stroke-dasharray) ana iş parçacığında çalışıp sayfa yüklenirken takılıyordu.

## New Behavior / Success Criteria
- Geçmiş ve ayarlar temp dosya + diske yazma + tek adımda yer değiştirme ile kaydedilir; her açılışta sağlam dosya
  history.bak'a kopyalanır; boş/yarım/eksik dosyada yedek kullanılır; kullanıcının boşalttığı liste ("[]") korunur.
  (Rust testleri: history_save_replaces_whole_file, history_cut_short_falls_back_to_backup, history_emptied_by_user_stays_empty)
- Posterler Cache Storage'dan blob olarak anında gösterilir, haftalıktan eskisi arka planda yenilenir, ~1500 sınır.
  (tests/posters.test.mjs). Son izlenenler kart görselleri de aynı önbellekten gelir.
- Açılış ekranı popover (top layer) olarak bir kez eklenir, taşınmaz; halka yalnızca döner (compositor).
- Mini modda çerçevedeki a.btn-help / a.btn-download gizlenir (localStorage `storage` olayı ile), JW PiP tuşunun adı
  "Videoyu küçült" / mini modda "Uygulamaya dön".

## Boundaries
- Never: sitenin dışındaki adreslerden poster almak (yalnızca aynı origin `/images/...`), oynatıcıyı değiştirmek.
