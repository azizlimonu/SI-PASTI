import api from './api'

export const piutangService = {
  // Daftar piutang TGR (satu baris per rekomendasi TGR) + ringkasan, sesuai hak akses
  getAll: (params = {}) =>
    api.get('/piutang-tgr', { params })
}