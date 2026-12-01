<template>
  <form
    @submit.prevent="handleSubmit"
    style="display:flex; flex-direction:column; gap:1rem;"
  >
    <div
      style="padding:0.75rem; border-radius:0.625rem; background:var(--bg-hover); margin-bottom:0.25rem;"
    >
      <p
        style="font-size:0.72rem; color:var(--text-muted); margin:0 0 0.25rem;"
      >
        Temuan
      </p>
      <p
        style="font-size:0.85rem; font-weight:500; color:var(--text-primary); margin:0;"
      >
        {{ temuan?.judul_temuan }}
      </p>
    </div>

    <div>
      <label class="input-label"
        >Uraian Rekomendasi <span style="color:#f87171;">*</span></label
      >
      <textarea
        v-model="form.uraian_rekomendasi"
        class="input-field"
        rows="3"
        placeholder="Uraian rekomendasi..."
        style="resize:vertical;"
      ></textarea>
    </div>
    <!-- Ditujukan kepada: instansi/perusahaan, nama, NIP/NIK, jabatan -->
    <div
      style="padding:0.875rem; border-radius:0.625rem; border:1px solid var(--border-color); display:flex; flex-direction:column; gap:0.75rem;"
    >
      <p
        style="font-size:0.8rem; font-weight:600; color:var(--text-secondary); margin:0;"
      >
        Ditujukan Kepada
      </p>

      <!-- Cari pihak yang sudah tersimpan agar tidak input ulang -->
      <div v-if="!pihakTerpilih" style="position:relative;">
        <label class="input-label">Cari pihak yang sudah ada (opsional)</label>
        <input
          v-model="cariPihak"
          type="text"
          class="input-field"
          placeholder="Ketik nama, NIP/NIK, atau instansi..."
          @input="onCariPihak"
        />
        <div
          v-if="hasilCari.length"
          style="position:absolute; left:0; right:0; z-index:20; max-height:12rem; overflow:auto; margin-top:0.25rem; background:var(--bg-card); border:1px solid var(--border-color); border-radius:0.5rem; box-shadow:var(--shadow-card);"
        >
          <button
            v-for="p in hasilCari"
            :key="p.id"
            type="button"
            style="display:block; width:100%; text-align:left; padding:0.5rem 0.75rem; background:none; border:none; cursor:pointer; color:var(--text-primary); font-size:0.8rem;"
            @click="pilihPihak(p)"
          >
            <strong>{{ p.nama }}</strong>
            <span style="color:var(--text-muted);">
              —
              {{ [p.jabatan, p.instansi_perusahaan].filter(Boolean).join(', ') || p.jenis_pihak }}
            </span>
          </button>
        </div>
      </div>
      <div
        v-else
        style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem; padding:0.5rem 0.75rem; border-radius:0.5rem; background:rgba(34,197,94,0.08); border:1px solid rgba(34,197,94,0.25);"
      >
        <span style="font-size:0.8rem; color:var(--text-primary);">
          Memakai pihak tersimpan: <strong>{{ pihakTerpilih.nama }}</strong>
        </span>
        <button
          type="button"
          class="btn-secondary"
          style="padding:0.25rem 0.625rem; font-size:0.75rem;"
          @click="lepasPihak"
        >
          Ganti
        </button>
      </div>

      <div style="display:grid; grid-template-columns:10rem 1fr; gap:0.75rem;">
        <div>
          <label class="input-label">Jenis</label>
          <select
            v-model="form.pihak.jenis_pihak"
            class="select-field"
            :disabled="!!pihakTerpilih"
          >
            <option value="Instansi/OPD">Instansi/OPD</option>
            <option value="Perusahaan">Perusahaan</option>
            <option value="Perorangan">Perorangan</option>
            <option value="Lainnya">Lainnya</option>
          </select>
        </div>
        <div>
          <label class="input-label"
            >Instansi/Perusahaan <span style="color:#f87171;">*</span></label
          >
          <input
            v-model="form.pihak.instansi_perusahaan"
            type="text"
            class="input-field"
            placeholder="Contoh: Dinas Pendidikan / CV Karya Mandiri"
            :disabled="!!pihakTerpilih"
          />
        </div>
      </div>

      <div v-if="form.pihak.jenis_pihak === 'Lainnya'">
        <label class="input-label">Jenis Lainnya</label>
        <input
          v-model="form.pihak.jenis_pihak_lainnya"
          type="text"
          class="input-field"
          placeholder="Sebutkan jenis pihak"
          :disabled="!!pihakTerpilih"
        />
      </div>

      <div>
        <label class="input-label">Nama yang Bersangkutan</label>
        <input
          v-model="form.pihak.nama"
          type="text"
          class="input-field"
          placeholder="Kosongkan jika ditujukan ke instansi/perusahaan"
          :disabled="!!pihakTerpilih"
        />
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.75rem;">
        <div>
          <label class="input-label">NIP (jika ASN)</label>
          <input
            v-model="form.pihak.nip"
            type="text"
            inputmode="numeric"
            class="input-field"
            placeholder="18 digit"
            :disabled="!!pihakTerpilih"
          />
        </div>
        <div>
          <label class="input-label">NIK (jika non-ASN)</label>
          <input
            v-model="form.pihak.nik"
            type="text"
            inputmode="numeric"
            class="input-field"
            placeholder="16 digit"
            :disabled="!!pihakTerpilih"
          />
        </div>
      </div>

      <div>
        <label class="input-label">Jabatan</label>
        <input
          v-model="form.pihak.jabatan"
          type="text"
          class="input-field"
          :disabled="!!pihakTerpilih"
        />
      </div>
    </div>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.75rem;">
      <div>
        <label class="input-label"
          >Ditujukan Kepada <span style="color:#f87171;">*</span></label
        >
        <input
          v-model="form.ditujukan_kepada"
          type="text"
          class="input-field"
          placeholder="Nama/jabatan/OPD"
        />
      </div>
      <div>
        <label class="input-label">Batas Waktu TL</label>
        <input v-model="form.batas_waktu_tl" type="date" class="input-field" />
      </div>
    </div>

    <div style="display:flex; align-items:center; gap:0.75rem;">
      <label
        style="display:flex; align-items:center; gap:0.5rem; cursor:pointer;"
      >
        <input
          v-model="form.adalah_tgr"
          type="checkbox"
          style="width:14px; height:14px; accent-color:var(--accent);"
        />
        <span style="font-size:0.85rem; color:var(--text-secondary);"
          >Temuan TGR</span
        >
      </label>
      <input
        v-if="form.adalah_tgr"
        :value="nilaiTemuanDisplay"
        @input="onNilaiTemuanInput"
        type="text"
        inputmode="decimal"
        class="input-field"
        placeholder="Contoh: 1.500.000,50"
        style="flex:1;"
      />
    </div>

    <!-- Dapat ditindaklanjuti dengan dokumen? -->
    <div>
      <label class="input-label">Dapat ditindaklanjuti dengan dokumen?</label>
      <div
        style="display:flex; align-items:center; gap:1.25rem; flex-wrap:wrap;"
      >
        <label
          style="display:flex; align-items:center; gap:0.4rem; cursor:pointer;"
        >
          <input v-model="form.perlu_tl" type="radio" :value="true" />
          <span style="font-size:0.85rem; color:var(--text-secondary);"
            >Ya</span
          >
        </label>
        <label
          style="display:flex; align-items:center; gap:0.4rem;"
          :style="{ cursor: form.adalah_tgr ? 'not-allowed' : 'pointer', opacity: form.adalah_tgr ? 0.5 : 1 }"
        >
          <input
            v-model="form.perlu_tl"
            type="radio"
            :value="false"
            :disabled="form.adalah_tgr"
          />
          <span style="font-size:0.85rem; color:var(--text-secondary);"
            >Tidak (mis. "pertahankan hal yang baik")</span
          >
        </label>
      </div>
      <p
        v-if="!form.perlu_tl"
        style="font-size:0.72rem; color:var(--text-muted); margin:0.375rem 0 0;"
      >
        Rekomendasi ini tidak masuk daftar tindak lanjut dan tidak dihitung
        sebagai belum ditindaklanjuti.
      </p>
    </div>

    <div v-if="form.perlu_tl">
      <label class="input-label">Batas Waktu TL</label>
      <input v-model="form.batas_waktu_tl" type="date" class="input-field" />
    </div>

    <div v-if="errorMsg" class="alert-danger">
      <span>{{ errorMsg }}</span>
    </div>

    <div style="display:flex; gap:0.75rem; justify-content:flex-end;">
      <button type="button" class="btn-secondary" @click="emit('cancel')">
        Batal
      </button>
      <button type="submit" class="btn-primary" :disabled="loading">
        <span v-if="loading" class="loading-spinner"></span>
        {{ loading ? 'Menyimpan...' : 'Simpan Rekomendasi' }}
      </button>
    </div>
  </form>
</template>

<script setup>
import { ref, watch, onBeforeUnmount } from 'vue'
import { pihakService } from '@/services/pihakService'
const props = defineProps({
  temuan: { type: Object, default: null },
  loading: { type: Boolean, default: false }
})

const emit = defineEmits(['submit', 'cancel'])

const errorMsg = ref('')
const nilaiTemuanDisplay = ref('')

// Format input jadi "1.500.000,50" saat diketik
const formatRupiahInput = (raw) => {
  let clean = raw.replace(/[^\d,]/g, '')
  const parts = clean.split(',')
  let intPart = (parts[0] || '').replace(/\D/g, '')
  intPart = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  if (parts.length > 1) {
    const decPart = parts.slice(1).join('').replace(/\D/g, '').slice(0, 2)
    return `${intPart},${decPart}`
  }
  return intPart
}

// Ubah "1.500.000,50" jadi angka 1500000.5 untuk dikirim ke backend
const parseRupiahInput = (display) => {
  if (!display) return null
  const normalized = display.replace(/\./g, '').replace(',', '.')
  const num = parseFloat(normalized)
  return isNaN(num) ? null : num
}

const onNilaiTemuanInput = (e) => {
  nilaiTemuanDisplay.value = formatRupiahInput(e.target.value)
}

const pihakKosong = () => ({
  nama: '',
  jenis_pihak: 'Instansi/OPD',
  jenis_pihak_lainnya: '',
  nip: '',
  nik: '',
  jabatan: '',
  instansi_perusahaan: ''
})

const form = ref({
  uraian_rekomendasi: '',
  adalah_tgr: false,
  nilai_temuan: null,
  batas_waktu_tl: '',
  perlu_tl: true,
  pihak: pihakKosong()
})

// Rekomendasi TGR selalu wajib ditindaklanjuti
watch(() => form.value.adalah_tgr, (tgr) => {
  if (tgr) form.value.perlu_tl = true
})

// Cari pihak tersimpan (hindari data ganda; riwayat TGR dan SKTJM per pihak tetap utuh)
const cariPihak = ref('')
const hasilCari = ref([])
const pihakTerpilih = ref(null)
let timerCari = null

const onCariPihak = () => {
  clearTimeout(timerCari)
  const q = cariPihak.value.trim()
  if (q.length < 2) { hasilCari.value = []; return }
  timerCari = setTimeout(async () => {
    try {
      const res = await pihakService.getAll({ search: q, limit: 8 })
      hasilCari.value = res.data.data || []
    } catch {
      hasilCari.value = []
    }
  }, 300)
}
onBeforeUnmount(() => clearTimeout(timerCari))

const pilihPihak = (p) => {
  pihakTerpilih.value = p
  form.value.pihak = {
    nama: p.nama || '',
    jenis_pihak: p.jenis_pihak || 'Instansi/OPD',
    jenis_pihak_lainnya: p.jenis_pihak_lainnya || '',
    nip: p.nip || '',
    nik: p.nik || '',
    jabatan: p.jabatan || '',
    instansi_perusahaan: p.instansi_perusahaan || ''
  }
  cariPihak.value = ''
  hasilCari.value = []
}

const lepasPihak = () => {
  pihakTerpilih.value = null
  form.value.pihak = pihakKosong()
}

const hapusSpasi = (s) => String(s || '').replace(/\s+/g, '')

const handleSubmit = () => {
  errorMsg.value = ''
  const f = form.value
  const p = f.pihak
  const nilaiTemuan = parseRupiahInput(nilaiTemuanDisplay.value)

  if (!f.uraian_rekomendasi.trim()) { errorMsg.value = 'Uraian rekomendasi wajib diisi.'; return }

  if (!pihakTerpilih.value) {
    const nip = hapusSpasi(p.nip)
    const nik = hapusSpasi(p.nik)
    if (!p.instansi_perusahaan.trim()) { errorMsg.value = 'Instansi/perusahaan wajib diisi.'; return }
    if (f.adalah_tgr && !p.nama.trim()) { errorMsg.value = 'Nama yang bersangkutan wajib diisi untuk rekomendasi TGR.'; return }
    if (nip && !/^\d{18}$/.test(nip)) { errorMsg.value = 'NIP harus 18 digit angka.'; return }
    if (nik && !/^\d{16}$/.test(nik)) { errorMsg.value = 'NIK harus 16 digit angka.'; return }
  }
  if (f.adalah_tgr && !nilaiTemuan) { errorMsg.value = 'Nilai temuan TGR wajib diisi.'; return }

  emit('submit', {
    uraian_rekomendasi: f.uraian_rekomendasi,
    adalah_tgr: f.adalah_tgr,
    nilai_temuan: f.adalah_tgr ? nilaiTemuan : null,
    perlu_tl: f.perlu_tl,
    batas_waktu_tl: f.perlu_tl ? (f.batas_waktu_tl || null) : null,
    ...(pihakTerpilih.value
      ? { pihak_id: pihakTerpilih.value.id }
      : { pihak_id: null, pihak: { ...p, nip: hapusSpasi(p.nip), nik: hapusSpasi(p.nik) } })
  })
}
</script>
