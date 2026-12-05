# Spec: Sonraki bölüm, yeni bölüm rozeti, resim içinde resim — V1

Status: implemented

## Objective
Dizi izleyen kullanıcı bölüm bitince elle aramadan sonrakine geçsin, takip ettiği dizilere yeni bölüm gelince
Son izlenenler'de görsün, başka iş yaparken videoyu küçük bir pencerede izlemeye devam edebilsin.

## Requirements / Success Criteria
1. **Otomatik sonraki bölüm**
   - Bir dizi bölümünde, videonun son 10 saniyesinde oynatıcının içinde (tam ekranda da) bir kutu çıkar:
     "Sonraki bölüm · N. Sezon M. Bölüm" + kalan saniye, "Şimdi izle" ve "İptal".
   - Sayaç videonun konumuna bağlıdır: duraklatınca durur, geri sarınca kutu kaybolur.
   - Video bitince (veya "Şimdi izle") sonraki bölümün sayfası açılır. Açılan sayfada oynatıcı kendiliğinden başlar. "İptal" bu bölüm için kapatır.
   - Son bölümde, filmde ve bölüm listesi alınamazsa hiçbir şey çıkmaz.
   - Sonraki bölümün adresini yalnızca üst sayfa bilir; oynatıcı çerçevesi sadece "git" der (güven sınırı).
2. **Yeni bölüm rozeti**
   - Son izlenenler'deki bir dizide, son izleme gününden sonra yayınlanmış ve kaldığın bölümden ileride bir bölüm
     varsa kartta turuncu "Yeni bölüm" etiketi görünür; üzerine gelince hangi bölüm olduğu yazar.
   - Ek ağ isteği yok: mevcut bölüm listesi önbelleği (6 sa) kullanılır.
3. **Resim içinde resim (PiP)**
   - JW Player kontrol çubuğunda PiP tuşu; tıklayınca video küçük, her şeyin üstünde duran pencerede oynar,
     tekrar tıklayınca geri döner.
   - "Küçültünce duraklat" açıkken PiP'teki video uygulama küçültülünce duraklamaz.

## Tech / Structure
- `src/history.js`: bölüm yardımcıları (`epIndex`, `epDate`, `epNewSince`), rozet, sonraki bölümü bulma.
- `src/watch.js` (yeni, `/*WATCH*/` ile inject.js'e eklenir; inject.js 500 satır sınırında): sayaç kutusu, PiP tuşu.
- `src/inject.js`: meter tick'ten ve mesaj dinleyicisinden bağlantılar.
- `tests/history.test.mjs`: saf fonksiyonların testleri.

## Commands
- JS testleri: `node --test tests/`
- Rust testleri + build: `cargo test --release && cargo build --release`

## Boundaries
- Always: sayfadan/çerçeveden gelen veriyi doğrula, mevcut stil (turuncu/gri, Segoe) ve shadow DOM kullan.
- Ask first: yeni ayar (Rust SETTINGS dizisi) eklemek, yeni bağımlılık.
- Never: çerçeveden gelen adrese gitmek, sitenin oynatıcısını değiştirmek.

## Out of Scope (Deferred)
- Ayarlardan otomatik geçişi kapatma anahtarı (Rust ayar dizisi değişir; şimdilik "İptal" yeterli).
- Tam ekrandayken sonraki bölümde tam ekranın sürmesi (tarayıcı kullanıcı hareketi ister).
- Jenerik atla, sonra izle listesi, uyku zamanlayıcı (önerilen sonraki özellikler).

## Plan / Tasks
- [x] T1 Saf yardımcılar + testler (önce kırmızı): `epIndex`, `epDate`, `epNewSince`. Verify: `node --test tests/`.
- [x] T2 Yeni bölüm rozeti (history.js). Verify: rozet test verisiyle görünür.
- [x] T3 Sonraki bölüm: üst sayfa bulur, çerçeveye yollar; sayaç kutusu + gitme (watch.js, inject.js). Verify: bölüm
      sonuna sarınca kutu, bitince sonraki bölüm açılır; İptal kapatır.
- [x] T4 PiP tuşu + küçültme istisnası (watch.js, inject.js). Verify: tuş görünür, PiP açılır, küçültünce oynamaya devam.
- [x] Checkpoint: tüm testler, build, gerçek uygulamada uçtan uca.
