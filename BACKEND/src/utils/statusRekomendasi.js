// Rekomendasi yang tidak memerlukan bukti tindak lanjut,
// mis. temuan positif dengan rekomendasi "pertahankan hal yang baik".
const STATUS_TANPA_TL = 'Tidak Perlu TL';

// perlu_tl dikirim sebagai boolean (JSON) atau string (multipart); kosong/tidak dikirim = perlu TL
const tanpaTl = (v) => v === false || v === 'false' || v === 0 || v === '0';

module.exports = { STATUS_TANPA_TL, tanpaTl };