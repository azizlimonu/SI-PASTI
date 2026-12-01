-- ============================================================
-- SI-PASTI — migrations/003_rekomendasi_tanpa_tl.sql
-- Menambah status 'Tidak Perlu TL' pada rekomendasis.status, untuk rekomendasi
-- yang tidak memerlukan bukti tindak lanjut (mis. temuan positif: "pertahankan hal yang baik").
-- Aman dijalankan berulang. Cocok untuk MySQL 8 dan MariaDB.
-- Jalankan:  mysql -u root -p si_pasti < migrations/003_rekomendasi_tanpa_tl.sql
-- ============================================================
ALTER TABLE rekomendasis
  MODIFY COLUMN status ENUM('Belum Ditindaklanjuti','Dalam Proses','Selesai','Tidak Perlu TL')
  DEFAULT 'Belum Ditindaklanjuti';

SELECT 'Migrasi 003_rekomendasi_tanpa_tl selesai' AS info;