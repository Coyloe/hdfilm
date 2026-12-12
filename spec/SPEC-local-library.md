# Spec: Yerel medya kütüphanesi — Rust altyapısı — V1

Status: implemented

## Objective
Kitaplık için Rust tarafı: seçilen yerel klasördeki videoları bulup veritabanında tutmak, klasörü izlemek, dosya
adlarından film/dizi bilgisini çıkarmak ve posterleri internetten bir kez indirip offline saklamak. Arayüz donmaz:
tüm disk, veritabanı ve ağ işi ana (UI) thread'in dışında.

## Requirements / Success Criteria
1. **Veritabanı** `%APPDATA%\hdfilm\library.db` (rusqlite, `journal_mode = WAL`, `synchronous = NORMAL`).
   `media_items(id, title, series_name, season, episode, file_path UNIQUE, poster_path, duration_sec,
   last_position_sec DEFAULT 0, watched DEFAULT 0, added_at)`, `title` indeksli (`file_path` UNIQUE zaten indeksli).
   Seçilen klasör `meta` tablosunda.
2. **Tarama ve izleme:** Kitaplık'taki "Klasör seç" (rfd) ve "Yenile" alt klasörlerle birlikte tarar (`.mp4 .mkv .webm .avi`);
   diskte olmayanlar silinir. Arka planda `notify` ile izlenir: eklenen, silinen, taşınan dosya kendiliğinden işlenir.
3. **Yarım dosya koruması:** yeni/değişen dosya, 2 sn boyu değişmeden durana ve özel (paylaşımsız) yazma kilidiyle
   açılabilene kadar bekletilir; kopyalanan/inen dosya yarım haliyle eklenmez.
4. **Ad ayrıştırma** (regex'ler `LazyLock` ile bir kez derlenir): `.`/`_` boşluk olur; çözünürlük, kaynak, codec, HDR, dil
   (TR, Dual, Dublaj, Altyazı), grup adları atılır; yıl ayrılır; `S01E02`, `1x02`, `Sezon 1 Bölüm 2`, `1. Sezon 2. Bölüm`
   desenleriyle dizi/film ayrımı otomatik.
5. **Posterler** (reqwest + tokio, anahtar gerektirmeyen kaynaklar): dizi → TVMaze; film (ve TVMaze'de olmayan dizi) →
   Wikipedia sayfa görseli (önce en, sonra tr; sayfa başlığı adı içermeli). iTunes Search artık film döndürmüyor.
   Orta boy (~342 px) indirilir, `%APPDATA%\hdfilm\posters\` içine yazılır. En çok 3 paralel indirme (`Semaphore`).
   Bulunamayan bir daha her taramada sorulmaz. Bir dizinin bölümleri tek posteri paylaşır.

## Tech / Structure
- `src/names.rs`: ad ayrıştırma (saf, testli).
- `src/library.rs`: veritabanı, tarama, izleme, yarım dosya koruması; tek bir arka plan thread'i veritabanının sahibi.
- `src/covers.rs`: poster arama/indirme (tokio runtime, semaphore), JSON'dan adres seçme (testli).
- `src/titlebar.*`: Kitaplık'ta "Klasör seç", "Yenile" ve durum satırı (klasör, öğe sayısı). Liste arayüzü sonraki adım.

## Boundaries
- Always: IPC sabit komutlar; poster adresi yalnızca https ve resim, en çok 2 MB; poster dosya adı temizlenmiş isimden.
- Never: ana thread'de disk/ağ/veritabanı işi; video dosyalarına yazmak (kilit kontrolü yalnızca açıp kapatır).

## Out of Scope (Deferred)
- Kitaplık liste/oynatma arayüzü, `duration_sec` doldurma (oynatıcı gelince).
- TMDB/OMDb (API anahtarı gerekir).
- Birden çok klasör.

## Plan / Tasks
- [x] T1 `names.rs` testleri → kod.
- [x] T2 `library.rs` veritabanı + tarama testleri → kod; izleme + yarım dosya koruması.
- [x] T3 `covers.rs` JSON seçici testleri → kod; semaphore'lu indirme.
- [x] T4 Uygulamaya bağla (Kitaplık tuşları, durum).
- [x] Checkpoint: testler, build, gerçek klasörle deneme (ekle, sil, kopyalanırken bekletme, posterler).
