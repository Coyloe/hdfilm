# Spec: Kitaplık arayüzü — V1

Status: implemented

## Objective
`SPEC-local-library.md`'deki verilerle Kitaplık görünümünü doldurmak: yerel film ve dizileri temaya uygun bir poster
ızgarasında göstermek, aramak, açmak ve elle düzeltmek.

## Requirements / Success Criteria
1. **Üst kontroller:** arama kutusu (yazdıkça süzer, 150 ms debounce; kartlar yeniden kurulmaz, yalnızca gizlenir/gösterilir;
   Türkçe büyük/küçük harf duyarsız), "Yenile", "Klasör seç / Klasörü değiştir", durum (klasör, sayı).
2. **Izgara:** A-Z (Türkçe sıralama, sayılar doğal). Dizinin bölümleri tek kartta. Orta boy poster (2:3, ~160 px), adı altında
   (dizide sezon/bölüm sayısı). Postersiz kart: temaya uygun yer tutucu (koyu degrade, ikon, ad).
   Yarım kalan içerik (0 < konum < süre): posterin alt kenarında ince turuncu çubuk. İzlendi: köşede onay rozeti.
   `<img loading="lazy" decoding="async">`. Hover: yalnızca `transform: scale(1.05)` (GPU, reflow yok).
3. **Tıklama:** film → Windows'ta varsayılan oynatıcıyla açılır. Dizi → bölüm seçici, kartın altında `position:absolute`,
   yüksek `z-index`, alttaki kartları itmeden üstlerinde; bölüme tıklayınca o bölüm açılır. Dışarı tık / Esc kapatır.
4. **Sağ tık menüsü:** "İsmi/Posteri düzenle" (ad kutusu + "Poster seç…" dosya penceresi), "İzlendi / İzlenmedi işaretle",
   "Dosya konumunu aç" (Gezgin'de dosya seçili). Dizide işlemler tüm bölümlere uygulanır. Klavye: Shift+F10 / menü tuşu.
5. Ad değişince poster yeniden aranır (elle seçilen poster kalır). Değişiklikler veritabanında, yeniden taramada korunur.

## Tech / Structure
- `src/library.rs`: liste JSON'u (`items`), işlemler (aç, konum, izlendi, ad, poster) — testli.
- `src/titlebar.rs`: IPC `item:<op>:<id>[:<arg>]` sabit işlem listesiyle ayrıştırılır; posterler `hdx` özel protokolüyle
  (`http://hdx.localhost/<dosya>`) yalnızca `posters\` içinden, adı doğrulanarak, UI thread dışında okunur.
- `src/libview.js`: gruplama, sıralama, arama, ilerleme (saf, `tests/libview.test.mjs`) + çizim. `titlebar.html` içine eklenir.

## Boundaries
- Always: IPC'de sayısal id, bilinen işlem; ad en çok 200 karakter, kontrol karakteri yok. Poster adı `[a-z0-9-]+.(jpg|png|webp)`.
- Never: arayüze dosya yolu göndermek; UI thread'de disk işi; video dosyasına yazmak.

## Out of Scope (Deferred)
- Uygulama içi oynatıcı ve izleme konumunu kaydetme (`last_position_sec` / `duration_sec` dış oynatıcıdan gelmez; çubuk veri
  oluşunca çıkar).
- Bölüm bazında izlendi işaretleme menüsü; sıralama seçenekleri.

## Plan / Tasks
- [x] T1 Rust: IPC ayrıştırma + poster adı doğrulama testleri → kod; liste JSON + işlemler testleri → kod; protokol.
- [x] T2 JS: `libGroup` / `libMatch` / `libProgress` testleri → kod.
- [x] T3 Arayüz: ızgara, kart, bölüm seçici, sağ tık menüsü, düzenleme penceresi.
- [x] Checkpoint: testler, build, gerçek uygulamada ekran görüntüleri, veri geri yükleme.
