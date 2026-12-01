<template>
  <div>
    <div class="page-header">
      <div>
        <h1 class="page-title">Piutang TGR</h1>
        <p class="page-subtitle">
          Tuntutan ganti rugi yang belum lunas —
          {{ auth.hasAllAccess ? 'semua keirbanan' : `Keirbanan ${auth.keirbanan}` }}
        </p>
      </div>
    </div>

    <!-- Ringkasan -->
    <div
      style="display:grid; grid-template-columns:repeat(auto-fit, minmax(230px, 1fr)); gap:1rem; margin-bottom:1rem;"
    >
      <StatCard
        label="Sisa Piutang"
        :value="ringkasan?.sisa ?? 0"
        is-currency
        color="red"
        :sub="`${ringkasan?.jumlah_pihak_berpiutang ?? 0} pihak berpiutang`"
        :loading="loading && !ringkasan"
      />
      <StatCard
        label="Terlunasi"
        :value="ringkasan?.total_terlunasi ?? 0"
        is-currency
        color="green"
        :sub="`dari ${formatRupiah(ringkasan?.total_nilai ?? 0)}`"
        :progress="ringkasan?.persen_lunas ?? 0"
        progress-label="Persen terlunasi"
        :loading="loading && !ringkasan"
      />
      <StatCard
        label="Lewat Jatuh Tempo"
        :value="ringkasan?.lewat_jatuh_tempo?.jumlah ?? 0"
        color="yellow"
        :sub="`Sisa ${formatRupiah(ringkasan?.lewat_jatuh_tempo?.nilai_sisa ?? 0)}`"
        :alert="(ringkasan?.lewat_jatuh_tempo?.jumlah ?? 0) > 0"
        :loading="loading && !ringkasan"
      />
      <StatCard
        label="Macet"
        :value="ringkasan?.macet?.jumlah ?? 0"
        color="purple"
        :sub="`Sisa ${formatRupiah(ringkasan?.macet?.nilai_sisa ?? 0)} · lebih dari 90 hari tanpa setoran`"
        :loading="loading && !ringkasan"
      />
    </div>

    <!-- Umur piutang + pihak terbesar -->
    <div
      v-if="ringkasan"
      style="display:grid; grid-template-columns:repeat(auto-fit, minmax(300px, 1fr)); gap:1rem; margin-bottom:1rem;"
    >
      <div class="glass-card" style="padding:1rem;">
        <p
          style="font-size:0.8rem; font-weight:600; color:var(--text-secondary); margin:0 0 0.625rem;"
        >
          Umur piutang (sejak LHP)
        </p>
        <div
          style="display:grid; grid-template-columns:repeat(4, 1fr); gap:0.5rem;"
        >
          <div
            v-for="a in ringkasan.aging"
            :key="a.rentang"
            style="padding:0.5rem; border-radius:0.5rem; background:var(--bg-hover); text-align:center;"
          >
            <div style="font-size:0.68rem; color:var(--text-muted);">
              {{ a.rentang }}
            </div>
            <div
              style="font-size:1rem; font-weight:600; color:var(--text-primary);"
            >
              {{ a.jumlah }}
            </div>
            <div style="font-size:0.68rem; color:var(--text-muted);">
              {{ formatRupiah(a.nilai_sisa) }}
            </div>
          </div>
        </div>
      </div>

      <div class="glass-card" style="padding:1rem;">
        <p
          style="font-size:0.8rem; font-weight:600; color:var(--text-secondary); margin:0 0 0.625rem;"
        >
          Pihak dengan sisa terbesar
        </p>
        <p
          v-if="!ringkasan.top_pihak.length"
          style="font-size:0.8rem; color:var(--text-muted); margin:0;"
        >
          Tidak ada piutang berjalan.
        </p>
        <div
          v-for="p in ringkasan.top_pihak"
          :key="`${p.pihak_id}-${p.nama}`"
          style="display:flex; justify-content:space-between; gap:0.75rem; font-size:0.8rem; padding:0.25rem 0;"
        >
          <span style="color:var(--text-primary);">{{ p.nama }}</span>
          <span style="color:var(--text-secondary); white-space:nowrap;">
            {{ formatRupiah(p.nilai_sisa) }}
          </span>
        </div>
      </div>
    </div>

    <!-- Filter -->
    <div
      class="glass-card"
      style="padding:1rem; margin-bottom:1rem; display:flex; gap:0.75rem; flex-wrap:wrap; align-items:center;"
    >
      <input
        v-model="filter.q"
        type="text"
        class="input-field"
        style="flex:1; min-width:220px;"
        placeholder="Cari nama, instansi, NIP/NIK, penugasan, atau temuan..."
        @input="cariKetik"
      />
      <select
        v-model="filter.tahun"
        class="select-field"
        style="width:140px;"
        @change="ubahFilter"
      >
        <option value="">Semua tahun</option>
        <option v-for="t in ui.daftarTahun" :key="t" :value="t">{{ t }}</option>
      </select>
      <select
        v-if="auth.hasAllAccess"
        v-model="filter.keirbanan"
        class="select-field"
        style="width:160px;"
        @change="ubahFilter"
      >
        <option value="">Semua keirbanan</option>
        <option v-for="kb in KEIRBANAN" :key="kb" :value="kb">
          Keirbanan {{ kb }}
        </option>
      </select>
      <select
        v-model="filter.status"
        class="select-field"
        style="width:180px;"
        @change="ubahFilter"
      >
        <option value="belum_lunas">Belum lunas</option>
        <option value="lewat_jatuh_tempo">Lewat jatuh tempo</option>
        <option value="macet">Macet</option>
        <option value="lunas">Lunas</option>
        <option value="semua">Semua status</option>
      </select>
      <select
        v-model="filter.urut"
        class="select-field"
        style="width:190px;"
        @change="ubahFilter"
      >
        <option value="sisa_desc">Urut: sisa terbesar</option>
        <option value="umur_desc">Urut: paling lama</option>
        <option value="batas_asc">Urut: jatuh tempo terdekat</option>
      </select>
    </div>

    <!-- Tabel -->
    <div class="glass-card">
      <div
        v-if="loading"
        style="padding:3rem; display:flex; justify-content:center;"
      >
        <span class="loading-spinner"></span>
      </div>

      <div v-else-if="galat" class="empty-state">
        <p style="font-weight:500; color:#f87171;">{{ galat }}</p>
      </div>

      <div v-else-if="!baris.length" class="empty-state">
        <p style="font-weight:500; color:var(--text-secondary);">
          Tidak ada piutang TGR yang cocok dengan filter.
        </p>
      </div>

      <div v-else class="table-wrapper" style="border:none; border-radius:0;">
        <table class="table-base">
          <thead>
            <tr>
              <th>Penerima</th>
              <th>Penugasan</th>
              <th style="text-align:right;">Nilai TGR</th>
              <th style="min-width:150px;">Terlunasi</th>
              <th style="text-align:right;">Sisa</th>
              <th>Jatuh Tempo</th>
              <th>Umur</th>
              <th>Status</th>
              <th style="text-align:right;">Aksi</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="r in baris" :key="r.id">
              <tr>
                <td>
                  <component
                    :is="r.pihak_id ? 'RouterLink' : 'span'"
                    :to="r.pihak_id ? `/pihak/${r.pihak_id}` : undefined"
                    :style="r.pihak_id ? 'color:var(--accent); text-decoration:none; font-weight:500;' : 'font-weight:500;'"
                  >
                    {{ r.pihak_nama || r.ditujukan_kepada }}
                  </component>
                  <div style="font-size:0.72rem; color:var(--text-muted);">
                    {{ [r.pihak_jabatan, r.pihak_instansi].filter(Boolean).join(' · ') }}
                  </div>
                  <div
                    v-if="r.pihak_nip || r.pihak_nik"
                    style="font-size:0.72rem; color:var(--text-muted);"
                  >
                    {{ r.pihak_nip || r.pihak_nik }}
                  </div>
                </td>
                <td style="font-size:0.82rem;">
                  <RouterLink
                    :to="`/penugasan/${r.penugasan_id}`"
                    style="color:var(--accent); text-decoration:none;"
                  >
                    {{ r.nama_penugasan }}
                  </RouterLink>
                  <div style="font-size:0.72rem; color:var(--text-muted);">
                    Keirbanan {{ r.keirbanan }} · {{ r.tahun }}
                  </div>
                </td>
                <td style="text-align:right; font-size:0.82rem;">
                  {{ formatRupiah(r.nilai_temuan) }}
                </td>
                <td style="font-size:0.82rem;">
                  {{ formatRupiah(r.nilai_terlunasi) }}
                  <span style="color:var(--text-muted);"
                    >({{ r.persen_lunas }}%)</span
                  >
                  <div
                    style="height:6px; border-radius:3px; background:var(--bg-hover); margin-top:4px;"
                  >
                    <div
                      :style="{
                        width: Math.min(r.persen_lunas, 100) + '%',
                        height: '100%',
                        borderRadius: '3px',
                        background: r.sisa <= 0 ? '#22c55e' : 'var(--accent)'
                      }"
                    ></div>
                  </div>
                </td>
                <td
                  style="text-align:right; font-size:0.82rem; font-weight:600;"
                >
                  {{ formatRupiah(r.sisa) }}
                </td>
                <td
                  style="font-size:0.82rem;"
                  :style="{ color: r.lewat_jatuh_tempo ? '#f87171' : 'inherit' }"
                >
                  {{ r.batas_waktu_tl ? formatDate(r.batas_waktu_tl, 'D MMM YYYY') : '-' }}
                </td>
                <td style="font-size:0.82rem;">
                  {{ r.umur_hari }} hari
                  <div style="font-size:0.72rem; color:var(--text-muted);">
                    {{ r.aging }}
                  </div>
                </td>
                <td>
                  <span
                    :class="`badge badge-${WARNA_STATUS[r.status_piutang] || 'gray'}`"
                  >
                    {{ r.status_piutang }}
                  </span>
                </td>
                <td>
                  <div
                    style="display:flex; gap:0.375rem; justify-content:flex-end;"
                  >
                    <button
                      class="btn-secondary"
                      style="font-size:0.72rem; padding:0.25rem 0.625rem;"
                      @click="bukaRiwayat(r)"
                    >
                      {{ terbuka[r.id] ? 'Tutup' : `Riwayat (${r.jumlah_setoran})` }}
                    </button>
                  </div>
                </td>
              </tr>

              <!-- Riwayat setoran -->
              <tr v-if="terbuka[r.id]">
                <td colspan="9" style="background:var(--bg-hover);">
                  <p
                    v-if="!riwayat[r.id]"
                    style="font-size:0.8rem; color:var(--text-muted); margin:0;"
                  >
                    Memuat riwayat setoran...
                  </p>
                  <p
                    v-else-if="!riwayat[r.id].length"
                    style="font-size:0.8rem; color:var(--text-muted); margin:0;"
                  >
                    Belum ada setoran. Setoran dicatat lewat Upload Bukti di
                    halaman penugasan.
                  </p>
                  <table
                    v-else
                    class="table-base"
                    style="background:transparent;"
                  >
                    <thead>
                      <tr>
                        <th>Tanggal Setor</th>
                        <th style="text-align:right;">Jumlah</th>
                        <th>Keterangan</th>
                        <th>Dicatat oleh</th>
                        <th>Bukti</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="s in riwayat[r.id]" :key="s.id">
                        <td style="font-size:0.82rem;">
                          {{ formatDate(s.tanggal_setor, 'D MMM YYYY') }}
                        </td>
                        <td style="text-align:right; font-size:0.82rem;">
                          {{ formatRupiah(s.jumlah_setoran) }}
                        </td>
                        <td style="font-size:0.82rem;">
                          {{ s.keterangan || '-' }}
                        </td>
                        <td style="font-size:0.82rem;">
                          {{ s.creator?.nama || '-' }}
                        </td>
                        <td>
                          <button
                            v-if="s.file_path"
                            class="btn-secondary"
                            style="font-size:0.72rem; padding:0.25rem 0.625rem;"
                            @click="unduhBukti(s)"
                          >
                            Unduh
                          </button>
                          <a
                            v-else-if="s.link_bukti"
                            :href="s.link_bukti"
                            target="_blank"
                            rel="noopener"
                            style="font-size:0.78rem; color:var(--accent);"
                          >
                            Buka link
                          </a>
                          <span
                            v-else
                            style="font-size:0.78rem; color:var(--text-muted);"
                            >-</span
                          >
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>

      <AppPagination
        :current-page="pagination.page"
        :total="pagination.total"
        :per-page="pagination.limit"
        @update:current-page="gantiHalaman"
      />
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { useUIStore } from '@/stores/ui'
import { useToast } from '@/composables/useToast'
import { useFileDownload } from '@/composables/useFileDownload'
import { piutangService } from '@/services/piutangService'
import { dokumenService } from '@/services/dokumenService'
import StatCard from '@/components/dashboard/StatCard.vue'
import AppPagination from '@/components/common/AppPagination.vue'
import { formatRupiah, formatDate } from '@/utils/format'
import { KEIRBANAN } from '@/utils/constants'

const auth = useAuthStore()
const ui = useUIStore()
const toast = useToast()
const { downloadFile } = useFileDownload()

const WARNA_STATUS = {
  Lunas: 'green',
  Berjalan: 'blue',
  'Lewat Jatuh Tempo': 'yellow',
  Macet: 'red'
}

const filter = ref({ q: '', tahun: '', keirbanan: '', status: 'belum_lunas', urut: 'sisa_desc' })
const page = ref(1)
const limit = 25

const loading = ref(false)
const galat = ref('')
const ringkasan = ref(null)
const baris = ref([])
const pagination = ref({ total: 0, page: 1, limit, total_pages: 1 })

const muat = async () => {
  loading.value = true
  galat.value = ''
  try {
    const res = await piutangService.getAll({
      q: filter.value.q || undefined,
      tahun: filter.value.tahun || undefined,
      keirbanan: filter.value.keirbanan || undefined,
      status: filter.value.status,
      urut: filter.value.urut,
      page: page.value,
      limit
    })
    ringkasan.value = res.data.ringkasan
    baris.value = res.data.data
    pagination.value = res.data.pagination
    terbuka.value = {}
  } catch (e) {
    galat.value = e.response?.data?.message || 'Gagal memuat data piutang TGR.'
  } finally {
    loading.value = false
  }
}

const ubahFilter = () => {
  page.value = 1
  muat()
}

let timerCari = null
const cariKetik = () => {
  clearTimeout(timerCari)
  timerCari = setTimeout(ubahFilter, 350)
}

const gantiHalaman = (p) => {
  page.value = p
  muat()
}

// Riwayat setoran per rekomendasi (dimuat saat dibuka)
const terbuka = ref({})
const riwayat = ref({})

const bukaRiwayat = async (r) => {
  terbuka.value[r.id] = !terbuka.value[r.id]
  if (!terbuka.value[r.id] || riwayat.value[r.id]) return
  try {
    const res = await dokumenService.getSetoranByRekomendasi(r.id)
    riwayat.value[r.id] = res.data.data || []
  } catch (e) {
    terbuka.value[r.id] = false
    toast.error(e.response?.data?.message || 'Gagal memuat riwayat setoran.')
  }
}

const unduhBukti = (s) =>
  downloadFile(dokumenService.downloadSetoran(s.id), `Bukti Setoran ${s.tanggal_setor}`)

onMounted(muat)
onBeforeUnmount(() => clearTimeout(timerCari))
</script>
