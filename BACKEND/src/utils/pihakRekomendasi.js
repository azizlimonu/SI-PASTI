const { Pihak } = require('../models');

const JENIS_VALID = ['ASN', 'Instansi/OPD', 'Perusahaan', 'Perorangan', 'Lainnya'];

// Error yang pesannya aman ditampilkan ke pengguna.
class PihakInputError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const bersih = (v) => (v === undefined || v === null ? '' : String(v).trim());
const angka = (v) => bersih(v).replace(/\s+/g, '');

// Teks tampilan untuk kolom ditujukan_kepada: "Nama, Jabatan, Instansi" (bagian kosong/kembar dilewati)
const susunDitujukanKepada = ({ nama, jabatan, instansi_perusahaan }) => {
  const bagian = [bersih(nama), bersih(jabatan), bersih(instansi_perusahaan)].filter(Boolean);
  return [...new Set(bagian)].join(', ');
};

// Menentukan pihak penerima rekomendasi:
//  - pihak_id          -> pakai pihak yang sudah tersimpan
//  - objek pihak       -> cari yang sama (NIP, NIK, atau nama+instansi); kalau belum ada, dibuat baru
//  - keduanya kosong   -> { pihak: null }, pemanggil memakai teks bebas ditujukan_kepada
// Mengembalikan { pihak, ditujukan_kepada } atau melempar PihakInputError.
const resolvePihak = async ({ pihak_id, pihak } = {}, user, { transaction, wajibNama = false } = {}) => {
  if (pihak_id) {
    const ada = await Pihak.findByPk(pihak_id, { transaction });
    if (!ada) throw new PihakInputError(404, 'Pihak tidak ditemukan.');
    return { pihak: ada, ditujukan_kepada: susunDitujukanKepada(ada) };
  }

  const p = pihak || {};
  const instansi = bersih(p.instansi_perusahaan);
  const namaInput = bersih(p.nama);
  const jabatan = bersih(p.jabatan);
  const nip = angka(p.nip);
  const nik = angka(p.nik);

  if (!instansi && !namaInput && !jabatan && !nip && !nik) {
    return { pihak: null, ditujukan_kepada: '' };
  }

  if (!instansi && !namaInput) {
    throw new PihakInputError(400, 'Instansi/perusahaan atau nama yang dituju wajib diisi.');
  }
  if (wajibNama && !namaInput) {
    throw new PihakInputError(400, 'Nama yang bersangkutan wajib diisi untuk rekomendasi TGR.');
  }
  if (nip && !/^\d{18}$/.test(nip)) throw new PihakInputError(400, 'NIP harus 18 digit angka.');
  if (nik && !/^\d{16}$/.test(nik)) throw new PihakInputError(400, 'NIK harus 16 digit angka.');

  const nama = namaInput || instansi;

  let ada = null;
  if (nip) ada = await Pihak.findOne({ where: { nip }, transaction });
  if (!ada && nik) ada = await Pihak.findOne({ where: { nik }, transaction });
  if (!ada && !nip && !nik) {
    ada = await Pihak.findOne({
      where: { nama, instansi_perusahaan: instansi || null },
      transaction
    });
  }

  if (!ada) {
    const jenis = nip ? 'ASN' : (JENIS_VALID.includes(p.jenis_pihak) ? p.jenis_pihak : 'Instansi/OPD');
    ada = await Pihak.create({
      nama,
      nip: nip || null,
      nik: nik || null,
      jabatan: jabatan || null,
      instansi_perusahaan: instansi || null,
      jenis_pihak: jenis,
      jenis_pihak_lainnya: jenis === 'Lainnya' ? (bersih(p.jenis_pihak_lainnya) || null) : null,
      keterangan: bersih(p.keterangan) || null,
      created_by: user.id
    }, { transaction });
  }

  return {
    pihak: ada,
    ditujukan_kepada: susunDitujukanKepada({
      nama: namaInput || ada.nama,
      jabatan: jabatan || ada.jabatan,
      instansi_perusahaan: instansi || ada.instansi_perusahaan
    })
  };
};

module.exports = { PihakInputError, resolvePihak, susunDitujukanKepada };