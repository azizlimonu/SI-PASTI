<template>
  <AppModal
    v-model="open"
    title="Ekspor Excel"
    subtitle="Satu file berisi data sesuai hak akses Anda"
    width="28rem"
  >
    <div style="display:flex; flex-direction:column; gap:1rem;">
      <div>
        <label class="input-label">Tahun</label>
        <select v-model="form.tahun" class="select-field">
          <option value="">Semua tahun</option>
          <option v-for="t in ui.daftarTahun" :key="t" :value="t">
            {{ t }}
          </option>
        </select>
      </div>

      <div>
        <label class="input-label">Keirbanan</label>
        <select
          v-model="form.keirbanan"
          class="select-field"
          :disabled="!auth.hasAllAccess"
        >
          <option v-if="auth.hasAllAccess" value="">Semua keirbanan</option>
          <option v-for="kb in daftarKeirbanan" :key="kb" :value="kb">
            Keirbanan {{ kb }}
          </option>
        </select>
      </div>

      <div>
        <label class="input-label">Sumber</label>
        <select v-model="form.sumber" class="select-field">
          <option value="">PKPT dan Non PKPT</option>
          <option value="PKPT">PKPT</option>
          <option value="NON_PKPT">Non PKPT</option>
        </select>
      </div>

      <p style="font-size:0.72rem; color:var(--text-muted); margin:0;">
        Link "Unduh" di dalam Excel membuka SI PASTI dan butuh login.
      </p>

      <div style="display:flex; gap:0.75rem; justify-content:flex-end;">
        <button type="button" class="btn-secondary" @click="open = false">
          Batal
        </button>
        <button
          type="button"
          class="btn-primary"
          :disabled="loading"
          @click="unduh"
        >
          <span v-if="loading" class="loading-spinner"></span>
          {{ loading ? 'Menyiapkan file...' : 'Unduh Excel' }}
        </button>
      </div>
    </div>
  </AppModal>
</template>

<script setup>
import { ref, watch } from 'vue'
import AppModal from '@/components/common/AppModal.vue'
import { useAuthStore } from '@/stores/auth'
import { useUIStore } from '@/stores/ui'
import { useFileDownload } from '@/composables/useFileDownload'
import { exportService } from '@/services/exportService'
import { KEIRBANAN } from '@/utils/constants'

const open = defineModel({ type: Boolean, default: false })

const auth = useAuthStore()
const ui = useUIStore()
const { downloadFile } = useFileDownload()

const loading = ref(false)
const daftarKeirbanan = auth.hasAllAccess ? KEIRBANAN : [auth.keirbanan]
const form = ref({ tahun: '', keirbanan: '', sumber: '' })

// Setiap dibuka: tahun mengikuti tahun aktif; keirbanan terkunci bila bukan akses penuh
watch(open, (buka) => {
  if (!buka) return
  form.value = {
    tahun: ui.tahunAktif,
    keirbanan: auth.hasAllAccess ? '' : auth.keirbanan,
    sumber: ''
  }
})

const unduh = async () => {
  const params = {}
  if (form.value.tahun) params.tahun = form.value.tahun
  if (form.value.keirbanan) params.keirbanan = form.value.keirbanan
  if (form.value.sumber) params.sumber = form.value.sumber

  loading.value = true
  const ok = await downloadFile(exportService.excel(params), 'Ekspor-SI-PASTI.xlsx')
  loading.value = false
  if (ok) open.value = false
}
</script>
