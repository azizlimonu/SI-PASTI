const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../models');
const { getKeirbanFilter } = require('../middleware/auth');
const writeLog = require('../utils/writelog');
const { STATUS_TANPA_TL } = require('../utils/statusRekomendasi');

// ═══════════════════════════════════════════
// HELPER
// ═══════════════════════════════════════════
const BACKEND_ROOT = path.resolve(__dirname, '..', '..');
const TZ_APP = 'Asia/Makassar'; // WITA
const KEIRBANAN_VALID = ['I', 'II', 'III', 'IV', 'V'];

// datetime tersimpan UTC -> tanggal WITA 'YYYY-MM-DD'
const WITA = (kolom) => `DATE_FORMAT(CONVERT_TZ(${kolom}, '+00:00', '+08:00'), '%Y-%m-%d')`;
const TGL = (kolom) => `DATE_FORMAT(${kolom}, '%Y-%m-%d')`;
const num = (v) => parseFloat(v || 0);
const bulat1 = (v) => Math.round(v * 10) / 10;

const jalankan = (sql, replacements = {}) =>
  sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

// Filter standar: tahun, keirbanan, sumber. Admin/irban otomatis dikunci ke keirbanannya sendiri.
const buatScope = (req) => {
  const { tahun, keirbanan, sumber } = req.query;
  const syarat = [];
  const rep = {};

  const filter = getKeirbanFilter(req.user, KEIRBANAN_VALID.includes(keirbanan) ? keirbanan : null);
  if (filter.keirbanan) {
    syarat.push('k.keirbanan = :kb');
    rep.kb = filter.keirbanan;
  }
  const th = parseInt(tahun, 10);
  if (th) {
    syarat.push('k.tahun = :tahun');
    rep.tahun = th;
  }
  if (['PKPT', 'NON_PKPT'].includes(sumber)) {
    syarat.push('k.sumber = :sumber');
    rep.sumber = sumber;
  }
  return {
    sql: syarat.map((s) => ` AND ${s}`).join(''),
    rep,
    tahun: th || null,
    keirbanan: filter.keirbanan || null,
    sumber: ['PKPT', 'NON_PKPT'].includes(sumber) ? sumber : null
  };
};

// Path file di DB relatif terhadap folder BACKEND (sama seperti yang dipakai endpoint download)
const pathRelatif = (filePath) => (filePath ? String(filePath).replace(/\\/g, '/') : '');
const adaDiServer = (filePath) => {
  if (!filePath) return '';
  try {
    return fs.existsSync(path.resolve(BACKEND_ROOT, pathRelatif(filePath))) ? 'Ya' : 'TIDAK ADA';
  } catch {
    return 'TIDAK ADA';
  }
};

const urlHttp = (u) => /^https?:\/\//i.test(String(u || '').trim());
const sel = (url, teks) => (url ? { text: teks, hyperlink: url } : '');

const LABEL_SUMBER = { PKPT: 'PKPT', NON_PKPT: 'Non PKPT' };
const FONT_LINK = { color: { argb: 'FF0563C1' }, underline: true };

// ═══════════════════════════════════════════
// PENULIS SHEET (streaming)
// kolom: [{ j: 'Judul', w: lebar, f: 'rupiah' | 'panjang' }]
// ═══════════════════════════════════════════
const gayaKolom = (k) => {
  if (k.f === 'rupiah') return { numFmt: '#,##0', alignment: { vertical: 'top' } };
  if (k.f === 'panjang') return { alignment: { wrapText: true, vertical: 'top' } };
  return { alignment: { vertical: 'top' } };
};

const tulisSheet = (wb, nama, kolom, baris) => {
  const ws = wb.addWorksheet(nama, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = kolom.map((k) => ({ width: k.w || 16, style: gayaKolom(k) }));

  const header = ws.addRow(kolom.map((k) => k.j));
  header.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  header.commit();

  baris.forEach((nilai) => {
    if (nilai.length !== kolom.length) {
      throw new Error(`Sheet ${nama}: baris berisi ${nilai.length} kolom, seharusnya ${kolom.length}`);
    }
    const row = ws.addRow(nilai);
    nilai.forEach((v, i) => {
      if (v && typeof v === 'object' && v.hyperlink) row.getCell(i + 1).font = FONT_LINK;
    });
    row.commit();
  });

  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: kolom.length } };
  ws.commit();
};

// ═══════════════════════════════════════════
// EKSPOR EXCEL
// GET /api/export/excel?tahun=&keirbanan=&sumber=
// ═══════════════════════════════════════════
const exportExcel = async (req, res) => {
  let mulaiStream = false;
  try {
    const user = req.user;
    const scope = buatScope(req);
    const S = scope.sql;
    const rep = scope.rep;

    // Basis link unduh: FRONTEND_URL di .env, kalau kosong pakai asal (origin) permintaan
    const BASE = String(process.env.FRONTEND_URL || req.get('origin') || '').replace(/\/+$/, '');
    const linkUnduh = (tipe, id, filePath) =>
      BASE && filePath ? sel(`${BASE}/unduh/${tipe}/${id}`, 'Unduh') : '';
    const linkLuar = (u) => (urlHttp(u) ? sel(String(u).trim(), String(u).trim()) : u || '');

    // ─────────── Ambil data (semua dibatasi scope) ───────────
    const pkptRows = await jalankan(
      `SELECT k.id, k.tahun, k.nama_program, k.sumber, k.keirbanan, k.status,
              (SELECT COUNT(*) FROM penugasans p WHERE p.pkpt_id = k.id) AS jumlah_penugasan
       FROM pkpt k WHERE 1=1${S}
       ORDER BY k.tahun DESC, k.keirbanan, k.sumber, k.id`,
      rep
    );

    const penugasanRows = await jalankan(
      `SELECT p.id, k.tahun, k.keirbanan, k.sumber, k.nama_program,
              p.jenis_penugasan, p.nama_penugasan, p.dasar_penugasan, p.status,
              ${TGL('p.tanggal_mulai')} AS tanggal_mulai, ${TGL('p.tanggal_selesai')} AS tanggal_selesai,
              s.nomor_spt,
              (SELECT GROUP_CONCAT(tm.nama ORDER BY tm.id SEPARATOR ', ') FROM tims tm
                WHERE tm.spt_id = s.id AND tm.jabatan_tim = 'Ketua Tim') AS ketua_tim,
              (SELECT MIN(${WITA('d.created_at')}) FROM dokumen_penugasans d
                WHERE d.penugasan_id = p.id AND d.jenis_dokumen = 'LHP') AS tanggal_lhp,
              (SELECT COUNT(*) FROM dokumen_penugasans d
                WHERE d.penugasan_id = p.id AND d.jenis_dokumen = 'LHP') AS jumlah_lhp,
              (SELECT COUNT(*) FROM temuan t JOIN dokumen_penugasans d ON d.id = t.dokumen_penugasan_id
                WHERE d.penugasan_id = p.id) AS jumlah_temuan,
              (SELECT COUNT(*) FROM rekomendasis r JOIN temuan t ON t.id = r.temuan_id
                JOIN dokumen_penugasans d ON d.id = t.dokumen_penugasan_id
                WHERE d.penugasan_id = p.id) AS jumlah_rekomendasi
       FROM penugasans p
       JOIN pkpt k ON k.id = p.pkpt_id
       LEFT JOIN spts s ON s.id = (SELECT MAX(s2.id) FROM spts s2 WHERE s2.penugasan_id = p.id)
       WHERE 1=1${S}
       ORDER BY k.tahun DESC, k.keirbanan, k.sumber, p.id`,
      rep
    );
    const penugasanById = new Map(penugasanRows.map((p) => [p.id, p]));

    const sptRows = await jalankan(
      `SELECT s.id AS spt_id, p.id AS penugasan_id, k.tahun, k.keirbanan, k.sumber, p.nama_penugasan,
              s.nomor_spt, s.jenis_kegiatan, s.jenis_kegiatan_lainnya, s.uraian_kegiatan,
              ${TGL('s.tanggal_mulai')} AS tanggal_mulai, ${TGL('s.tanggal_selesai')} AS tanggal_selesai,
              s.jumlah_hari, s.file_spt, s.link_spt, ${WITA('s.created_at')} AS tanggal_upload,
              tm.jabatan_tim, tm.nip, tm.nama AS nama_tim
       FROM spts s
       JOIN penugasans p ON p.id = s.penugasan_id
       JOIN pkpt k ON k.id = p.pkpt_id
       LEFT JOIN tims tm ON tm.spt_id = s.id
       WHERE 1=1${S}
       ORDER BY s.id,
                FIELD(tm.jabatan_tim, 'Pengendali Mutu', 'Pengendali Teknis', 'Ketua Tim', 'Anggota'), tm.id`,
      rep
    );

    const dokumenRows = await jalankan(
      `SELECT d.id, k.tahun, k.keirbanan, k.sumber, p.nama_penugasan, d.jenis_dokumen,
              d.jenis_dokumen_lainnya, d.judul_dokumen, ${WITA('d.created_at')} AS tanggal_upload,
              u.nama AS pengunggah, d.file_path, d.link_dokumen
       FROM dokumen_penugasans d
       JOIN penugasans p ON p.id = d.penugasan_id
       JOIN pkpt k ON k.id = p.pkpt_id
       LEFT JOIN users u ON u.id = d.created_by
       WHERE 1=1${S}
       ORDER BY k.tahun DESC, k.keirbanan, p.id, d.id`,
      rep
    );

    const temuanRows = await jalankan(
      `SELECT t.id, t.dokumen_penugasan_id AS dokumen_id, p.id AS penugasan_id,
              d.judul_dokumen AS judul_lhp, ${WITA('d.created_at')} AS tanggal_lhp,
              d.file_path AS file_lhp, d.link_dokumen AS link_lhp,
              k.tahun, k.keirbanan, k.sumber, p.jenis_penugasan, p.nama_penugasan,
              jt.kode AS kode_temuan, jt.uraian AS uraian_kode,
              COALESCE(kj.nama, kt.nama) AS kategori,
              t.judul_temuan, t.uraian_temuan,
              (SELECT COUNT(*) FROM rekomendasis r WHERE r.temuan_id = t.id) AS jumlah_rekomendasi
       FROM temuan t
       JOIN dokumen_penugasans d ON d.id = t.dokumen_penugasan_id
       JOIN penugasans p ON p.id = d.penugasan_id
       JOIN pkpt k ON k.id = p.pkpt_id
       LEFT JOIN jenis_temuan jt ON jt.id = t.jenis_temuan_id
       LEFT JOIN kategori_temuan kj ON kj.id = jt.kategori_id
       LEFT JOIN kategori_temuan kt ON kt.id = t.kategori_temuan_id
       WHERE 1=1${S}
       ORDER BY k.tahun DESC, k.keirbanan, p.id, d.id, t.id`,
      rep
    );

    const rekRows = await jalankan(
      `SELECT r.id, r.temuan_id, k.tahun, k.keirbanan, k.sumber, p.nama_penugasan, t.judul_temuan,
              r.uraian_rekomendasi, r.ditujukan_kepada, r.pihak_id, ph.nama AS pihak_nama,
              ph.instansi_perusahaan AS pihak_instansi, ph.nip AS pihak_nip, ph.nik AS pihak_nik,
              ph.jabatan AS pihak_jabatan,
              r.adalah_tgr, r.nilai_temuan, r.nilai_terlunasi,
              ${TGL('r.batas_waktu_tl')} AS batas_waktu_tl, r.status,
              (SELECT COUNT(*) FROM tindak_lanjuts x WHERE x.rekomendasi_id = r.id) AS jumlah_tl
       FROM rekomendasis r
       JOIN temuan t ON t.id = r.temuan_id
       JOIN dokumen_penugasans d ON d.id = t.dokumen_penugasan_id
       JOIN penugasans p ON p.id = d.penugasan_id
       JOIN pkpt k ON k.id = p.pkpt_id
       LEFT JOIN pihaks ph ON ph.id = r.pihak_id
       WHERE 1=1${S}
       ORDER BY k.tahun DESC, k.keirbanan, p.id, t.id, r.id`,
      rep
    );

    const tlRows = await jalankan(
      `SELECT x.id, x.rekomendasi_id, k.tahun, k.keirbanan, k.sumber, p.nama_penugasan,
              x.uraian_tl, ${TGL('x.tanggal_tl')} AS tanggal_tl, x.status_penerimaan,
              u.nama AS pencatat,
              (SELECT COUNT(*) FROM tindak_lanjut_buktis tb WHERE tb.tindak_lanjut_id = x.id) AS jumlah_bukti
       FROM tindak_lanjuts x
       JOIN rekomendasis r ON r.id = x.rekomendasi_id
       JOIN temuan t ON t.id = r.temuan_id
       JOIN dokumen_penugasans d ON d.id = t.dokumen_penugasan_id
       JOIN penugasans p ON p.id = d.penugasan_id
       JOIN pkpt k ON k.id = p.pkpt_id
       LEFT JOIN users u ON u.id = x.created_by
       WHERE 1=1${S}
       ORDER BY k.tahun DESC, k.keirbanan, r.id, x.tanggal_tl, x.id`,
      rep
    );

    const buktiRows = await jalankan(
      `SELECT b.id, tb.tindak_lanjut_id, r.id AS rekomendasi_id, k.tahun, k.keirbanan, k.sumber,
              p.nama_penugasan, b.judul_bukti, b.keterangan, ${WITA('b.created_at')} AS tanggal_upload,
              u.nama AS pengunggah, b.file_path, b.link_bukti
       FROM tindak_lanjut_buktis tb
       JOIN bukti_tl b ON b.id = tb.bukti_id
       JOIN tindak_lanjuts x ON x.id = tb.tindak_lanjut_id
       JOIN rekomendasis r ON r.id = x.rekomendasi_id
       JOIN temuan t ON t.id = r.temuan_id
       JOIN dokumen_penugasans d ON d.id = t.dokumen_penugasan_id
       JOIN penugasans p ON p.id = d.penugasan_id
       JOIN pkpt k ON k.id = p.pkpt_id
       LEFT JOIN users u ON u.id = b.uploaded_by
       WHERE 1=1${S}
       ORDER BY k.tahun DESC, k.keirbanan, r.id, x.id, b.id`,
      rep
    );

    const setoranRows = await jalankan(
      `SELECT sg.id, sg.rekomendasi_id, k.tahun, k.keirbanan, k.sumber, p.nama_penugasan,
              ph.nama AS pihak_nama, sg.jumlah_setoran, ${TGL('sg.tanggal_setor')} AS tanggal_setor,
              sg.keterangan, sg.file_path, sg.link_bukti
       FROM setoran_tgrs sg
       JOIN rekomendasis r ON r.id = sg.rekomendasi_id
       JOIN temuan t ON t.id = r.temuan_id
       JOIN dokumen_penugasans d ON d.id = t.dokumen_penugasan_id
       JOIN penugasans p ON p.id = d.penugasan_id
       JOIN pkpt k ON k.id = p.pkpt_id
       LEFT JOIN pihaks ph ON ph.id = r.pihak_id
       WHERE 1=1${S}
       ORDER BY k.tahun DESC, k.keirbanan, r.id, sg.tanggal_setor, sg.id`,
      rep
    );

    // Pihak: hanya yang dipakai rekomendasi dalam cakupan (admin/irban tidak melihat pihak keirbanan lain)
    const pihakIds = [...new Set(rekRows.map((r) => r.pihak_id).filter(Boolean))];
    const pihakRows = pihakIds.length
      ? await jalankan(
        `SELECT id, nama, nip, nik, jabatan, instansi_perusahaan, jenis_pihak, jenis_pihak_lainnya, keterangan
           FROM pihaks WHERE id IN (:ids) ORDER BY nama, id`,
        { ids: pihakIds }
      )
      : [];

    // ─────────── Olah data turunan ───────────
    const tlPerRek = new Map();
    tlRows.forEach((x) => {
      if (!tlPerRek.has(x.rekomendasi_id)) tlPerRek.set(x.rekomendasi_id, []);
      tlPerRek.get(x.rekomendasi_id).push(x);
    });
    const rekPerTemuan = new Map();
    rekRows.forEach((r) => {
      if (!rekPerTemuan.has(r.temuan_id)) rekPerTemuan.set(r.temuan_id, []);
      rekPerTemuan.get(r.temuan_id).push(r);
    });

    // Progress tindak lanjut satu rekomendasi (sama dengan aturan status di aplikasi):
    //  - TGR: persen nilai terlunasi; non-TGR: porsi TL berstatus Diterima
    //  - status Selesai (otomatis/manual) = 100%
    //  - Tidak Perlu TL: tidak dihitung (progress dikosongkan)
    const hitungProgress = (r) => {
      const daftar = tlPerRek.get(r.id) || [];
      if (r.status === STATUS_TANPA_TL) {
        return { daftar, diterima: 0, sebagian: 0, belum: 0, persen: '', ket: 'Tidak perlu tindak lanjut', tanpaTl: true };
      }
      const diterima = daftar.filter((x) => x.status_penerimaan === 'Diterima').length;
      const sebagian = daftar.filter((x) => x.status_penerimaan === 'Sebagian Diterima').length;
      const belum = daftar.length - diterima - sebagian;
      let persen = 0;
      let ket = '';
      if (r.adalah_tgr) {
        const total = num(r.nilai_temuan);
        const lunas = num(r.nilai_terlunasi);
        persen = total > 0 ? Math.min(100, bulat1((lunas / total) * 100)) : 0;
        ket = `TGR terlunasi ${persen}% (Rp ${Math.round(lunas).toLocaleString('id-ID')} dari Rp ${Math.round(total).toLocaleString('id-ID')})`;
      } else if (daftar.length === 0) {
        ket = 'Belum ada tindak lanjut';
      } else {
        persen = bulat1((diterima / daftar.length) * 100);
        ket = `${diterima} dari ${daftar.length} tindak lanjut diterima`;
      }
      if (r.status === 'Selesai') persen = 100;
      return { daftar, diterima, sebagian, belum, persen, ket };
    };

    // ─────────── Mulai kirim file ───────────
    const sekarang = new Date();
    const stempel = new Intl.DateTimeFormat('en-CA', {
      timeZone: TZ_APP, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(sekarang).reduce((o, p) => ({ ...o, [p.type]: p.value }), {});
    const namaFile = `Ekspor-SI-PASTI_${scope.tahun || 'semua-tahun'}_Kb-${scope.keirbanan || 'semua'}_${stempel.year}${stempel.month}${stempel.day}-${stempel.hour}${stempel.minute}.xlsx`;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${namaFile}"`);
    mulaiStream = true;

    const wb = new ExcelJS.stream.xlsx.WorkbookWriter({
      stream: res,
      useStyles: true,
      useSharedStrings: false
    });
    wb.creator = 'SI PASTI';
    wb.created = sekarang;

    // 1) Ringkasan
    {
      const ws = wb.addWorksheet('Ringkasan');
      ws.columns = [{ width: 38 }, { width: 34 }];
      const judul = ws.addRow(['Ekspor Data SI PASTI']);
      judul.getCell(1).font = { bold: true, size: 14 };
      judul.commit();
      const tambah = (a, b, tebal) => {
        const row = ws.addRow([a, b]);
        if (tebal) row.getCell(1).font = { bold: true };
        if (b && typeof b === 'object' && b.hyperlink) row.getCell(2).font = FONT_LINK;
        row.commit();
      };
      const kosong = () => ws.addRow([]).commit();

      kosong();
      tambah('Diekspor oleh', `${user.nama} (${user.role})`);
      tambah('Waktu ekspor (WITA)', `${stempel.year}-${stempel.month}-${stempel.day} ${stempel.hour}:${stempel.minute}`);
      tambah('Cakupan akses', user.keirbanan === 'ALL' ? 'Semua keirbanan' : `Keirbanan ${user.keirbanan}`);
      tambah('Filter tahun', scope.tahun || 'Semua');
      tambah('Filter keirbanan', scope.keirbanan || 'Semua');
      tambah('Filter sumber', scope.sumber ? LABEL_SUMBER[scope.sumber] : 'Semua');
      tambah('Basis link unduh', BASE || '(kosong — isi FRONTEND_URL di .env)');
      kosong();

      tambah('JUMLAH DATA', '', true);
      tambah('PKPT / wadah Non PKPT', pkptRows.length);
      tambah('Penugasan', penugasanRows.length);
      tambah('SPT', new Set(sptRows.map((s) => s.spt_id)).size);
      tambah('Anggota tim SPT', sptRows.filter((s) => s.nama_tim).length);
      tambah('Dokumen', dokumenRows.length);
      tambah('Temuan', temuanRows.length);
      tambah('Rekomendasi', rekRows.length);
      tambah('Tindak lanjut', tlRows.length);
      tambah('Bukti TL (unik)', new Set(buktiRows.map((b) => b.id)).size);
      tambah('Setoran TGR', setoranRows.length);
      tambah('Pihak', pihakRows.length);
      kosong();

      tambah('REKOMENDASI PER STATUS', '', true);
      ['Belum Ditindaklanjuti', 'Dalam Proses', 'Selesai', STATUS_TANPA_TL].forEach((st) =>
        tambah(st, rekRows.filter((r) => r.status === st).length)
      );
      kosong();

      const tgr = rekRows.filter((r) => r.adalah_tgr);
      const totalTgr = tgr.reduce((a, r) => a + num(r.nilai_temuan), 0);
      const lunasTgr = tgr.reduce((a, r) => a + num(r.nilai_terlunasi), 0);
      tambah('TGR', '', true);
      tambah('Jumlah rekomendasi TGR', tgr.length);
      tambah('Total nilai TGR (Rp)', Math.round(totalTgr));
      tambah('Terlunasi (Rp)', Math.round(lunasTgr));
      tambah('Sisa piutang (Rp)', Math.round(Math.max(totalTgr - lunasTgr, 0)));
      tambah('Persen terlunasi (%)', totalTgr > 0 ? bulat1((lunasTgr / totalTgr) * 100) : 0);
      kosong();
      tambah('Catatan', 'Link "Unduh" butuh login ke aplikasi SI PASTI.');
      ws.commit();
    }

    // 2) PKPT
    tulisSheet(wb, 'PKPT', [
      { j: 'ID', w: 8 }, { j: 'Tahun', w: 9 }, { j: 'Keirbanan', w: 11 }, { j: 'Sumber', w: 11 },
      { j: 'Nama Program', w: 50, f: 'panjang' }, { j: 'Status', w: 11 }, { j: 'Jumlah Penugasan', w: 12 }
    ], pkptRows.map((k) => [
      k.id, k.tahun, k.keirbanan, LABEL_SUMBER[k.sumber] || k.sumber, k.nama_program, k.status, k.jumlah_penugasan
    ]));

    // 3) Penugasan
    tulisSheet(wb, 'Penugasan', [
      { j: 'ID', w: 8 }, { j: 'Tahun', w: 9 }, { j: 'Keirbanan', w: 11 }, { j: 'Sumber', w: 11 },
      { j: 'Program PKPT', w: 36, f: 'panjang' }, { j: 'Jenis Penugasan', w: 18 },
      { j: 'Nama Penugasan', w: 46, f: 'panjang' }, { j: 'Dasar Penugasan', w: 24, f: 'panjang' },
      { j: 'Status', w: 13 }, { j: 'Tanggal Mulai', w: 13 }, { j: 'Tanggal Selesai', w: 13 },
      { j: 'Nomor SPT', w: 26 }, { j: 'Ketua Tim', w: 26 }, { j: 'Tanggal LHP (upload)', w: 15 },
      { j: 'Jumlah LHP', w: 10 }, { j: 'Jumlah Temuan', w: 10 }, { j: 'Jumlah Rekomendasi', w: 12 }
    ], penugasanRows.map((p) => [
      p.id, p.tahun, p.keirbanan, LABEL_SUMBER[p.sumber] || p.sumber,
      p.sumber === 'PKPT' ? p.nama_program : '-', p.jenis_penugasan, p.nama_penugasan, p.dasar_penugasan || '',
      p.status, p.tanggal_mulai || '', p.tanggal_selesai || '', p.nomor_spt || '', p.ketua_tim || '',
      p.tanggal_lhp || '', p.jumlah_lhp, p.jumlah_temuan, p.jumlah_rekomendasi
    ]));

    // 4) SPT + Tim
    tulisSheet(wb, 'SPT+Tim', [
      { j: 'ID SPT', w: 8 }, { j: 'ID Penugasan', w: 11 }, { j: 'Tahun', w: 9 }, { j: 'Keirbanan', w: 11 },
      { j: 'Sumber', w: 11 }, { j: 'Nama Penugasan', w: 40, f: 'panjang' }, { j: 'Nomor SPT', w: 26 },
      { j: 'Jenis Kegiatan', w: 18 }, { j: 'Uraian Kegiatan', w: 32, f: 'panjang' },
      { j: 'Tanggal Mulai', w: 13 }, { j: 'Tanggal Selesai', w: 13 }, { j: 'Jumlah Hari', w: 9 },
      { j: 'Jabatan Tim', w: 18 }, { j: 'NIP', w: 22 }, { j: 'Nama', w: 30 },
      { j: 'File SPT (path relatif)', w: 38 }, { j: 'Link Unduh SPT', w: 12 }, { j: 'Link SPT (eksternal)', w: 30 }
    ], sptRows.map((s) => [
      s.spt_id, s.penugasan_id, s.tahun, s.keirbanan, LABEL_SUMBER[s.sumber] || s.sumber, s.nama_penugasan,
      s.nomor_spt, s.jenis_kegiatan === 'Lainnya' && s.jenis_kegiatan_lainnya ? s.jenis_kegiatan_lainnya : s.jenis_kegiatan,
      s.uraian_kegiatan, s.tanggal_mulai || '', s.tanggal_selesai || '', s.jumlah_hari || '',
      s.jabatan_tim || '', s.nip || '', s.nama_tim || '',
      pathRelatif(s.file_spt), linkUnduh('spt', s.spt_id, s.file_spt), linkLuar(s.link_spt)
    ]));

    // 5) Dokumen
    tulisSheet(wb, 'Dokumen', [
      { j: 'ID', w: 8 }, { j: 'Tahun', w: 9 }, { j: 'Keirbanan', w: 11 }, { j: 'Sumber', w: 11 },
      { j: 'Nama Penugasan', w: 40, f: 'panjang' }, { j: 'Jenis Dokumen', w: 16 },
      { j: 'Judul Dokumen', w: 44, f: 'panjang' }, { j: 'Tanggal Upload', w: 14 }, { j: 'Pengunggah', w: 24 },
      { j: 'File (path relatif)', w: 38 }, { j: 'Link Unduh', w: 11 }, { j: 'Link (eksternal)', w: 30 }
    ], dokumenRows.map((d) => [
      d.id, d.tahun, d.keirbanan, LABEL_SUMBER[d.sumber] || d.sumber, d.nama_penugasan,
      d.jenis_dokumen === 'Lainnya' && d.jenis_dokumen_lainnya ? d.jenis_dokumen_lainnya : d.jenis_dokumen,
      d.judul_dokumen, d.tanggal_upload || '', d.pengunggah || '',
      pathRelatif(d.file_path), linkUnduh('dokumen', d.id, d.file_path), linkLuar(d.link_dokumen)
    ]));

    // 6) Temuan
    tulisSheet(wb, 'Temuan', [
      { j: 'ID', w: 8 }, { j: 'Tahun', w: 9 }, { j: 'Keirbanan', w: 11 }, { j: 'Sumber', w: 11 },
      { j: 'Jenis Penugasan', w: 16 }, { j: 'Nama Penugasan', w: 38, f: 'panjang' },
      { j: 'LHP', w: 34, f: 'panjang' }, { j: 'Tanggal LHP (upload)', w: 15 },
      { j: 'Kode Temuan', w: 12 }, { j: 'Uraian Kode', w: 36, f: 'panjang' }, { j: 'Kategori', w: 24, f: 'panjang' },
      { j: 'Judul Temuan', w: 36, f: 'panjang' }, { j: 'Uraian Temuan', w: 60, f: 'panjang' },
      { j: 'Jumlah Rekomendasi', w: 12 }
    ], temuanRows.map((t) => [
      t.id, t.tahun, t.keirbanan, LABEL_SUMBER[t.sumber] || t.sumber, t.jenis_penugasan, t.nama_penugasan,
      t.judul_lhp, t.tanggal_lhp || '', t.kode_temuan || '(manual)', t.uraian_kode || '', t.kategori || '',
      t.judul_temuan, t.uraian_temuan, t.jumlah_rekomendasi
    ]));

    // 7) Rekomendasi
    tulisSheet(wb, 'Rekomendasi', [
      { j: 'ID', w: 8 }, { j: 'ID Temuan', w: 9 }, { j: 'Tahun', w: 9 }, { j: 'Keirbanan', w: 11 },
      { j: 'Sumber', w: 11 }, { j: 'Nama Penugasan', w: 36, f: 'panjang' }, { j: 'Judul Temuan', w: 34, f: 'panjang' },
      { j: 'Uraian Rekomendasi', w: 60, f: 'panjang' }, { j: 'Ditujukan Kepada', w: 28, f: 'panjang' },
      { j: 'Nama Penerima', w: 28 }, { j: 'Instansi/Perusahaan', w: 30, f: 'panjang' }, { j: 'NIP', w: 22 },
      { j: 'NIK', w: 20 }, { j: 'Jabatan', w: 26, f: 'panjang' },
      { j: 'TGR?', w: 7 }, { j: 'Nilai Temuan (Rp)', w: 18, f: 'rupiah' },
      { j: 'Terlunasi (Rp)', w: 18, f: 'rupiah' }, { j: 'Sisa (Rp)', w: 18, f: 'rupiah' },
      { j: 'Batas Waktu TL', w: 14 }, { j: 'Status', w: 21 }, { j: 'Jumlah TL', w: 9 }
    ], rekRows.map((r) => [
      r.id, r.temuan_id, r.tahun, r.keirbanan, LABEL_SUMBER[r.sumber] || r.sumber, r.nama_penugasan,
      r.judul_temuan, r.uraian_rekomendasi, r.ditujukan_kepada, r.pihak_nama || '',
      r.pihak_instansi || '', r.pihak_nip || '', r.pihak_nik || '', r.pihak_jabatan || '',
      r.adalah_tgr ? 'Ya' : 'Tidak',
      r.adalah_tgr ? num(r.nilai_temuan) : '', r.adalah_tgr ? num(r.nilai_terlunasi) : '',
      r.adalah_tgr ? Math.max(num(r.nilai_temuan) - num(r.nilai_terlunasi), 0) : '',
      r.batas_waktu_tl || '', r.status, r.jumlah_tl
    ]));

    // 8) Tindak Lanjut
    tulisSheet(wb, 'TL', [
      { j: 'ID', w: 8 }, { j: 'ID Rekomendasi', w: 12 }, { j: 'Tahun', w: 9 }, { j: 'Keirbanan', w: 11 },
      { j: 'Sumber', w: 11 }, { j: 'Nama Penugasan', w: 36, f: 'panjang' },
      { j: 'Uraian Tindak Lanjut', w: 60, f: 'panjang' }, { j: 'Tanggal TL', w: 13 },
      { j: 'Status Penerimaan', w: 18 }, { j: 'Dicatat Oleh', w: 24 }, { j: 'Jumlah Bukti', w: 10 }
    ], tlRows.map((x) => [
      x.id, x.rekomendasi_id, x.tahun, x.keirbanan, LABEL_SUMBER[x.sumber] || x.sumber, x.nama_penugasan,
      x.uraian_tl, x.tanggal_tl || '', x.status_penerimaan, x.pencatat || '', x.jumlah_bukti
    ]));

    // 9) Bukti TL
    tulisSheet(wb, 'Bukti TL', [
      { j: 'ID Bukti', w: 9 }, { j: 'ID TL', w: 8 }, { j: 'ID Rekomendasi', w: 12 }, { j: 'Tahun', w: 9 },
      { j: 'Keirbanan', w: 11 }, { j: 'Sumber', w: 11 }, { j: 'Nama Penugasan', w: 36, f: 'panjang' },
      { j: 'Judul Bukti', w: 40, f: 'panjang' }, { j: 'Keterangan', w: 36, f: 'panjang' },
      { j: 'Tanggal Upload', w: 14 }, { j: 'Pengunggah', w: 24 },
      { j: 'File (path relatif)', w: 38 }, { j: 'Link Unduh', w: 11 }, { j: 'Link (eksternal)', w: 30 }
    ], buktiRows.map((b) => [
      b.id, b.tindak_lanjut_id, b.rekomendasi_id, b.tahun, b.keirbanan, LABEL_SUMBER[b.sumber] || b.sumber,
      b.nama_penugasan, b.judul_bukti, b.keterangan || '', b.tanggal_upload || '', b.pengunggah || '',
      pathRelatif(b.file_path), linkUnduh('bukti', b.id, b.file_path), linkLuar(b.link_bukti)
    ]));

    // 10) Setoran TGR
    tulisSheet(wb, 'Setoran TGR', [
      { j: 'ID', w: 8 }, { j: 'ID Rekomendasi', w: 12 }, { j: 'Tahun', w: 9 }, { j: 'Keirbanan', w: 11 },
      { j: 'Sumber', w: 11 }, { j: 'Nama Penugasan', w: 36, f: 'panjang' }, { j: 'Pihak', w: 28 },
      { j: 'Jumlah Setoran (Rp)', w: 18, f: 'rupiah' }, { j: 'Tanggal Setor', w: 13 },
      { j: 'Keterangan', w: 36, f: 'panjang' },
      { j: 'File (path relatif)', w: 38 }, { j: 'Link Unduh', w: 11 }, { j: 'Link Bukti (eksternal)', w: 30 }
    ], setoranRows.map((s) => [
      s.id, s.rekomendasi_id, s.tahun, s.keirbanan, LABEL_SUMBER[s.sumber] || s.sumber, s.nama_penugasan,
      s.pihak_nama || '', num(s.jumlah_setoran), s.tanggal_setor || '', s.keterangan || '',
      pathRelatif(s.file_path), linkUnduh('setoran', s.id, s.file_path), linkLuar(s.link_bukti)
    ]));

    // 11) Pihak
    tulisSheet(wb, 'Pihak', [
      { j: 'ID', w: 8 }, { j: 'Nama', w: 34, f: 'panjang' }, { j: 'Jenis Pihak', w: 16 }, { j: 'NIP', w: 22 },
      { j: 'NIK', w: 20 }, { j: 'Jabatan', w: 28, f: 'panjang' }, { j: 'Instansi/Perusahaan', w: 32, f: 'panjang' },
      { j: 'Keterangan', w: 32, f: 'panjang' }, { j: 'Jumlah Rekomendasi', w: 12 },
      { j: 'Total Nilai TGR (Rp)', w: 18, f: 'rupiah' }, { j: 'Terlunasi (Rp)', w: 18, f: 'rupiah' },
      { j: 'Sisa (Rp)', w: 18, f: 'rupiah' }
    ], pihakRows.map((p) => {
      const milik = rekRows.filter((r) => r.pihak_id === p.id);
      const tgr = milik.filter((r) => r.adalah_tgr);
      const total = tgr.reduce((a, r) => a + num(r.nilai_temuan), 0);
      const lunas = tgr.reduce((a, r) => a + num(r.nilai_terlunasi), 0);
      return [
        p.id, p.nama, p.jenis_pihak === 'Lainnya' && p.jenis_pihak_lainnya ? p.jenis_pihak_lainnya : p.jenis_pihak,
        p.nip || '', p.nik || '', p.jabatan || '', p.instansi_perusahaan || '', p.keterangan || '',
        milik.length, total, lunas, Math.max(total - lunas, 0)
      ];
    }));

    // 12) Berkas — semua file yang diunggah, satu daftar
    {
      const berkas = [];
      const sudahSpt = new Set();
      sptRows.forEach((s) => {
        if (sudahSpt.has(s.spt_id) || (!s.file_spt && !s.link_spt)) return;
        sudahSpt.add(s.spt_id);
        berkas.push(['SPT', s.spt_id, s.nomor_spt, s.tahun, s.keirbanan, s.nama_penugasan,
          s.tanggal_upload || '', pathRelatif(s.file_spt), adaDiServer(s.file_spt),
          linkUnduh('spt', s.spt_id, s.file_spt), linkLuar(s.link_spt)]);
      });
      dokumenRows.forEach((d) => {
        if (!d.file_path && !d.link_dokumen) return;
        berkas.push([`Dokumen — ${d.jenis_dokumen}`, d.id, d.judul_dokumen, d.tahun, d.keirbanan, d.nama_penugasan,
        d.tanggal_upload || '', pathRelatif(d.file_path), adaDiServer(d.file_path),
        linkUnduh('dokumen', d.id, d.file_path), linkLuar(d.link_dokumen)]);
      });
      const sudahBukti = new Set();
      buktiRows.forEach((b) => {
        if (sudahBukti.has(b.id) || (!b.file_path && !b.link_bukti)) return;
        sudahBukti.add(b.id);
        berkas.push(['Bukti TL', b.id, b.judul_bukti, b.tahun, b.keirbanan, b.nama_penugasan,
          b.tanggal_upload || '', pathRelatif(b.file_path), adaDiServer(b.file_path),
          linkUnduh('bukti', b.id, b.file_path), linkLuar(b.link_bukti)]);
      });
      setoranRows.forEach((s) => {
        if (!s.file_path && !s.link_bukti) return;
        berkas.push(['Bukti Setoran TGR', s.id, `Setoran ${s.tanggal_setor || ''}`.trim(), s.tahun, s.keirbanan,
          s.nama_penugasan, s.tanggal_setor || '', pathRelatif(s.file_path), adaDiServer(s.file_path),
          linkUnduh('setoran', s.id, s.file_path), linkLuar(s.link_bukti)]);
      });

      tulisSheet(wb, 'Berkas', [
        { j: 'Jenis Berkas', w: 22 }, { j: 'ID', w: 8 }, { j: 'Judul / Nomor', w: 44, f: 'panjang' },
        { j: 'Tahun', w: 9 }, { j: 'Keirbanan', w: 11 }, { j: 'Nama Penugasan', w: 40, f: 'panjang' },
        { j: 'Tanggal', w: 13 }, { j: 'File (path relatif)', w: 40 }, { j: 'Ada di Server?', w: 13 },
        { j: 'Link Unduh', w: 11 }, { j: 'Link (eksternal)', w: 30 }
      ], berkas);
    }

    // 13) Master Gabungan — satu baris per rekomendasi (temuan tanpa rekomendasi tetap muncul satu baris)
    {
      const master = [];
      temuanRows.forEach((t) => {
        const pg = penugasanById.get(t.penugasan_id) || {};
        const daftarRek = rekPerTemuan.get(t.id) || [null];
        daftarRek.forEach((r) => {
          const induk = [
            t.tahun, t.keirbanan, LABEL_SUMBER[t.sumber] || t.sumber,
            t.sumber === 'PKPT' ? pg.nama_program || '' : '-',
            t.jenis_penugasan, t.nama_penugasan, pg.status || '', pg.nomor_spt || '', pg.ketua_tim || '',
            t.tanggal_lhp || '', t.judul_lhp,
            t.kode_temuan || '(manual)', t.kategori || '', t.judul_temuan, t.uraian_temuan
          ];
          const lhpFile = [pathRelatif(t.file_lhp), linkUnduh('dokumen', t.dokumen_id, t.file_lhp)];
          const ids = [t.penugasan_id, t.id];

          if (!r) {
            master.push([...induk, '(belum ada rekomendasi)', ...Array(12).fill(''), 0, ...Array(5).fill(''), ...lhpFile, ...ids, '']);
            return;
          }
          const pr = hitungProgress(r);
          const tglTerakhir = pr.daftar.length ? pr.daftar[pr.daftar.length - 1].tanggal_tl : '';
          const uraianTl = pr.daftar
            .map((x, i) => `${i + 1}) ${x.tanggal_tl || '-'} [${x.status_penerimaan}] ${x.uraian_tl}`)
            .join('\n');
          const statusTl = pr.daftar.length
            ? `${pr.diterima} diterima, ${pr.sebagian} sebagian, ${pr.belum} belum`
            : '-';
          const total = num(r.nilai_temuan);
          const lunas = num(r.nilai_terlunasi);
          master.push([
            ...induk,
            r.uraian_rekomendasi, r.ditujukan_kepada, r.pihak_nama || '',
            r.pihak_instansi || '', r.pihak_nip || '', r.pihak_nik || '', r.pihak_jabatan || '',
            r.adalah_tgr ? 'Ya' : 'Tidak',
            r.adalah_tgr ? total : '', r.adalah_tgr ? lunas : '', r.adalah_tgr ? Math.max(total - lunas, 0) : '',
            r.batas_waktu_tl || '', r.status, pr.daftar.length, uraianTl, statusTl, tglTerakhir || '',
            pr.persen, pr.ket,
            ...lhpFile, ...ids, r.id
          ]);
        });
      });

      tulisSheet(wb, 'Master Gabungan', [
        { j: 'Tahun', w: 8 }, { j: 'Keirbanan', w: 10 }, { j: 'Sumber', w: 10 }, { j: 'Program PKPT', w: 30, f: 'panjang' },
        { j: 'Jenis Penugasan', w: 16 }, { j: 'Nama Penugasan', w: 38, f: 'panjang' }, { j: 'Status Penugasan', w: 13 },
        { j: 'Nomor SPT', w: 24 }, { j: 'Ketua Tim', w: 24 }, { j: 'Tanggal LHP (upload)', w: 14 },
        { j: 'Judul LHP', w: 32, f: 'panjang' }, { j: 'Kode Temuan', w: 12 }, { j: 'Kategori Temuan', w: 22, f: 'panjang' },
        { j: 'Judul Temuan', w: 32, f: 'panjang' }, { j: 'Uraian Temuan', w: 56, f: 'panjang' },
        { j: 'Uraian Rekomendasi', w: 56, f: 'panjang' }, { j: 'Ditujukan Kepada', w: 26, f: 'panjang' },
        { j: 'Nama Penerima', w: 26 }, { j: 'Instansi/Perusahaan', w: 28, f: 'panjang' }, { j: 'NIP', w: 22 },
        { j: 'NIK', w: 20 }, { j: 'Jabatan', w: 24, f: 'panjang' },
        { j: 'TGR?', w: 7 }, { j: 'Nilai Temuan (Rp)', w: 17, f: 'rupiah' },
        { j: 'Terlunasi (Rp)', w: 17, f: 'rupiah' }, { j: 'Sisa (Rp)', w: 17, f: 'rupiah' },
        { j: 'Batas Waktu TL', w: 13 }, { j: 'Status Rekomendasi', w: 20 }, { j: 'Jumlah TL', w: 9 },
        { j: 'Uraian Tindak Lanjut', w: 60, f: 'panjang' }, { j: 'Status Penerimaan TL', w: 28, f: 'panjang' },
        { j: 'Tanggal TL Terakhir', w: 14 }, { j: 'Progress TL (%)', w: 11 },
        { j: 'Keterangan Progress', w: 40, f: 'panjang' },
        { j: 'LHP (path relatif)', w: 36 }, { j: 'Link Unduh LHP', w: 12 },
        { j: 'ID Penugasan', w: 11 }, { j: 'ID Temuan', w: 10 }, { j: 'ID Rekomendasi', w: 12 }
      ], master);
    }

    await wb.commit();

    // Catatan audit — kegagalan tulis log tidak membatalkan unduhan (writeLog menelan error sendiri)
    await writeLog(
      user.id,
      user.nama,
      'Ekspor Excel',
      'Ekspor',
      `Tahun ${scope.tahun || 'semua'}, Keirbanan ${scope.keirbanan || 'semua'}, Sumber ${scope.sumber ? LABEL_SUMBER[scope.sumber] : 'semua'} — ${rekRows.length} rekomendasi, ${temuanRows.length} temuan`,
      user.keirbanan
    );
  } catch (e) {
    if (mulaiStream || res.headersSent) {
      // Sebagian file sudah terkirim: putus koneksi supaya unduhan ditandai gagal, bukan file rusak diam-diam
      return res.destroy(e);
    }
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan server: ' + e.message
    });
  }
};

module.exports = { exportExcel };