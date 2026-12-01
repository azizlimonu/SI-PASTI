const {
  Temuan, Rekomendasi, DokumenPenugasan,
  Penugasan, Pkpt, Pihak, User, sequelize,
  TindakLanjut, BuktiTL,
  JenisTemuan, SubKelompokTemuan, KategoriTemuan
} = require('../models');
const { InputError, resolveKodeKategori } = require('../utils/kodeTemuan');
const KATEGORI_WAJIB = true;
const { bolehAkses, keirbananDariDokumen, tolakAkses } = require('../utils/akses');
const writeLog = require('../utils/writelog');
const { STATUS_TANPA_TL, tanpaTl } = require('../utils/statusRekomendasi');

// ═══════════════════════════════════════════
// GET TEMUAN BY DOKUMEN
// ═══════════════════════════════════════════
const getTemuanByDokumen = async (req, res) => {
  try {
    const { dokumen_id } = req.params;

    const keirbanan = await keirbananDariDokumen(dokumen_id);
    if (keirbanan === null) {
      return res.status(404).json({ success: false, message: 'Dokumen tidak ditemukan.' });
    }
    if (!bolehAkses(req.user, keirbanan)) {
      return tolakAkses(res, req.user);
    }

    const { page = 1, limit = 25 } = req.query
    const offset = (parseInt(page) - 1) * parseInt(limit)

    const { count, rows } = await Temuan.findAndCountAll({
      where: { dokumen_penugasan_id: dokumen_id },
      include: [
        { model: User, as: 'creator', attributes: ['id', 'nama'] },
        {
          model: JenisTemuan,
          as: 'jenisTemuan',
          attributes: ['id', 'kode', 'uraian'],
          include: [
            { model: SubKelompokTemuan, as: 'subKelompok', attributes: ['id', 'kode', 'nama'] },
            { model: KategoriTemuan, as: 'kategori', attributes: ['id', 'kode', 'nama'] }
          ]
        },
        { model: KategoriTemuan, as: 'kategori', attributes: ['id', 'kode', 'nama'] },
        {
          model: Rekomendasi,
          as: 'rekomendasis',
          include: [
            { model: Pihak, as: 'pihak' },
            {
              model: TindakLanjut,
              as: 'tindakLanjuts',
              include: [{ model: BuktiTL, as: 'buktis', through: { attributes: [] } }]
            }
          ]
        }
      ],
      order: [['created_at', 'ASC']],
      limit: parseInt(limit),
      offset,
      distinct: true
    });

    const data = rows.map(t => {
      const tj = t.toJSON();
      tj.kategori_efektif = tj.jenisTemuan?.kategori || tj.kategori || null;
      tj.rekomendasis = (tj.rekomendasis || []).map(r => {
        r.ada_bukti_tl = (r.tindakLanjuts || []).some(
          tl => tl.status_penerimaan === 'Diterima' && tl.buktis && tl.buktis.length > 0
        );
        return r;
      });
      return tj;
    });

    return res.json({
      success: true,
      data,
      pagination: {
        total: count,
        page: parseInt(page),
        limit: parseInt(limit),
        total_pages: Math.ceil(count / parseInt(limit))
      }
    })
  } catch (e) {
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan server: ' + e.message
    });
  }
};

// ═══════════════════════════════════════════
// CREATE TEMUAN (batch — bisa banyak sekaligus)
// ═══════════════════════════════════════════
const createTemuan = async (req, res) => {
  const transaction = await sequelize.transaction();
  try {
    const { dokumen_penugasan_id, temuan } = req.body;
    const user = req.user;

    if (!dokumen_penugasan_id || !temuan || !Array.isArray(temuan)) {
      await transaction.rollback();
      return res.status(400).json({
        success: false,
        message: 'Dokumen ID dan data temuan wajib diisi.'
      });
    }

    // Cek dokumen adalah LHP
    const dokumen = await DokumenPenugasan.findByPk(dokumen_penugasan_id, {
      include: [{
        model: Penugasan,
        as: 'penugasan',
        include: [{ model: Pkpt, as: 'pkpt' }]
      }]
    });

    if (!dokumen) {
      await transaction.rollback();
      return res.status(404).json({
        success: false,
        message: 'Dokumen tidak ditemukan.'
      });
    }

    if (dokumen.jenis_dokumen !== 'LHP') {
      await transaction.rollback();
      return res.status(400).json({
        success: false,
        message: 'Temuan hanya bisa ditambahkan pada dokumen LHP.'
      });
    }

    if (user.keirbanan !== 'ALL' &&
      dokumen.penugasan.pkpt.keirbanan !== user.keirbanan) {
      await transaction.rollback();
      return res.status(403).json({
        success: false,
        message: `Akses ditolak.`
      });
    }

    const hasil = [];

    for (const t of temuan) {
      if (!t.uraian_temuan) continue;

      // Kode temuan baku (jenis_temuan_id) ATAU kategori untuk temuan manual (kategori_temuan_id)
      let kode;
      try {
        kode = await resolveKodeKategori(
          t,
          dokumen.penugasan.jenis_penugasan,
          { kategoriWajib: KATEGORI_WAJIB, transaction }
        );
      } catch (err) {
        if (err instanceof InputError) {
          await transaction.rollback();
          return res.status(err.status).json({ success: false, message: err.message });
        }
        throw err;
      }

      // Judul boleh kosong kalau memakai kode baku: dipakai uraian kodenya
      const judul = t.judul_temuan || kode.uraian_kode;
      if (!judul) continue;

      const temuanBaru = await Temuan.create({
        dokumen_penugasan_id,
        jenis_temuan_id: kode.jenis_temuan_id,
        kategori_temuan_id: kode.kategori_temuan_id,
        judul_temuan: String(judul).slice(0, 255),
        uraian_temuan: t.uraian_temuan,
        created_by: user.id
      }, { transaction });

      const rekomendasiHasil = [];

      if (t.rekomendasi && Array.isArray(t.rekomendasi)) {
        for (const r of t.rekomendasi) {
          if (r.adalah_tgr && tanpaTl(r.perlu_tl)) {
            await transaction.rollback();
            return res.status(400).json({
              success: false,
              message: 'Rekomendasi TGR wajib ditindaklanjuti, tidak bisa ditandai tidak perlu TL.'
            });
          }
          const rek = await Rekomendasi.create({
            temuan_id: temuanBaru.id,
            uraian_rekomendasi: r.uraian_rekomendasi,
            pihak_id: r.pihak_id || null,
            ditujukan_kepada: r.ditujukan_kepada,
            adalah_tgr: r.adalah_tgr || false,
            nilai_temuan: r.adalah_tgr ? r.nilai_temuan : null,
            nilai_terlunasi: 0,
            batas_waktu_tl: r.batas_waktu_tl || null,
            status: tanpaTl(r.perlu_tl) ? STATUS_TANPA_TL : 'Belum Ditindaklanjuti',
            created_by: user.id
          }, { transaction });

          rekomendasiHasil.push(rek);
        }
      }

      hasil.push({ ...temuanBaru.toJSON(), rekomendasis: rekomendasiHasil });
    }

    await transaction.commit();

    await writeLog(
      user.id,
      user.nama,
      'Tambah Temuan',
      'LHP',
      `${hasil.length} temuan pada ${dokumen.judul_dokumen}`,
      dokumen.penugasan.pkpt.keirbanan
    );

    return res.status(201).json({
      success: true,
      message: `${hasil.length} temuan berhasil disimpan.`,
      data: hasil
    });
  } catch (e) {
    await transaction.rollback();
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan server: ' + e.message
    });
  }
};

// ═══════════════════════════════════════════
// UPDATE TEMUAN
// ═══════════════════════════════════════════
const updateTemuan = async (req, res) => {
  try {
    const { judul_temuan, uraian_temuan } = req.body;
    const user = req.user;

    const temuan = await Temuan.findByPk(req.params.id, {
      include: [{
        model: DokumenPenugasan,
        as: 'dokumen',
        include: [{
          model: Penugasan,
          as: 'penugasan',
          include: [{ model: Pkpt, as: 'pkpt' }]
        }]
      }]
    });

    if (!temuan) {
      return res.status(404).json({
        success: false,
        message: 'Temuan tidak ditemukan.'
      });
    }

    if (user.keirbanan !== 'ALL' &&
      temuan.dokumen.penugasan.pkpt.keirbanan !== user.keirbanan) {
      return res.status(403).json({
        success: false,
        message: `Akses ditolak.`
      });
    }

    // Kode/kategori hanya diubah bila dikirim. jenis_temuan_id: null = lepas kode (jadi temuan manual).
    const perubahanKode = {};
    const kirimJenis = Object.prototype.hasOwnProperty.call(req.body, 'jenis_temuan_id');
    const kirimKategori = Object.prototype.hasOwnProperty.call(req.body, 'kategori_temuan_id');
    if (kirimJenis || kirimKategori) {
      try {
        const kode = await resolveKodeKategori(
          {
            jenis_temuan_id: kirimJenis ? (req.body.jenis_temuan_id || null) : temuan.jenis_temuan_id,
            kategori_temuan_id: kirimKategori ? (req.body.kategori_temuan_id || null) : temuan.kategori_temuan_id
          },
          temuan.dokumen.penugasan.jenis_penugasan,
          { kategoriWajib: KATEGORI_WAJIB }
        );
        perubahanKode.jenis_temuan_id = kode.jenis_temuan_id;
        perubahanKode.kategori_temuan_id = kode.kategori_temuan_id;
      } catch (err) {
        if (err instanceof InputError) {
          return res.status(err.status).json({ success: false, message: err.message });
        }
        throw err;
      }
    }

    await temuan.update({
      judul_temuan: judul_temuan || temuan.judul_temuan,
      uraian_temuan: uraian_temuan || temuan.uraian_temuan,
      ...perubahanKode
    });

    await writeLog(
      user.id,
      user.nama,
      'Edit Temuan',
      'LHP',
      `${temuan.judul_temuan}`,
      temuan.dokumen.penugasan.pkpt.keirbanan
    );

    return res.json({
      success: true,
      message: 'Temuan berhasil diupdate.',
      data: temuan
    });
  } catch (e) {
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan server: ' + e.message
    });
  }
};

// ═══════════════════════════════════════════
// DELETE TEMUAN
// ═══════════════════════════════════════════
const deleteTemuan = async (req, res) => {
  try {
    const user = req.user;

    const temuan = await Temuan.findByPk(req.params.id, {
      include: [
        { model: Rekomendasi, as: 'rekomendasis' },
        {
          model: DokumenPenugasan,
          as: 'dokumen',
          include: [{
            model: Penugasan,
            as: 'penugasan',
            include: [{ model: Pkpt, as: 'pkpt' }]
          }]
        }
      ]
    });

    if (!temuan) {
      return res.status(404).json({
        success: false,
        message: 'Temuan tidak ditemukan.'
      });
    }

    if (user.keirbanan !== 'ALL' &&
      temuan.dokumen.penugasan.pkpt.keirbanan !== user.keirbanan) {
      return res.status(403).json({
        success: false,
        message: `Akses ditolak.`
      });
    }

    if (temuan.rekomendasis && temuan.rekomendasis.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Temuan tidak bisa dihapus karena masih memiliki rekomendasi. Hapus rekomendasi terlebih dahulu.'
      });
    }

    const logDetail = temuan.judul_temuan;
    const keirbanan = temuan.dokumen.penugasan.pkpt.keirbanan;

    await temuan.destroy();

    await writeLog(
      user.id,
      user.nama,
      'Hapus Temuan',
      'LHP',
      logDetail,
      keirbanan
    );

    return res.json({
      success: true,
      message: 'Temuan berhasil dihapus.'
    });
  } catch (e) {
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan server: ' + e.message
    });
  }
};

module.exports = {
  getTemuanByDokumen,
  createTemuan,
  updateTemuan,
  deleteTemuan
};