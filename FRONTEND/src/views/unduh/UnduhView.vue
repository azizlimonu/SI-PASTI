<template>
  <div
    class="glass-card"
    style="max-width:32rem; margin:3rem auto; padding:2rem; text-align:center;"
  >
    <h1 class="page-title" style="font-size:1.1rem; margin-bottom:0.75rem;">
      Unduh Berkas
    </h1>

    <p
      v-if="status === 'proses'"
      style="font-size:0.85rem; color:var(--text-muted);"
    >
      <span class="loading-spinner"></span> Menyiapkan unduhan...
    </p>
    <p
      v-else-if="status === 'selesai'"
      style="font-size:0.85rem; color:var(--text-secondary);"
    >
      Unduhan dimulai. Jika berkas tidak muncul, klik "Unduh Lagi".
    </p>
    <p v-else-if="status === 'gagal'" style="font-size:0.85rem; color:#f87171;">
      Berkas tidak dapat diunduh. Alasannya tampil di pojok kanan atas.
    </p>
    <p v-else style="font-size:0.85rem; color:#f87171;">
      Jenis berkas tidak dikenal.
    </p>

    <div
      style="display:flex; gap:0.75rem; justify-content:center; margin-top:1.25rem;"
    >
      <button
        class="btn-primary"
        :disabled="status === 'proses' || status === 'tidak-dikenal'"
        @click="unduh"
      >
        Unduh Lagi
      </button>
      <RouterLink to="/" class="btn-secondary">Ke Beranda</RouterLink>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { useFileDownload } from '@/composables/useFileDownload'

const route = useRoute()
const { downloadFile } = useFileDownload()

// Link "Unduh" di file Excel: /unduh/<jenis>/<id>
const JALUR = {
  spt: (id) => `/spt/${id}/download`,
  dokumen: (id) => `/dokumen/${id}/download`,
  bukti: (id) => `/bukti/${id}/download`,
  setoran: (id) => `/dokumen/setoran/${id}/download`
}

const status = ref('proses')

const unduh = async () => {
  const buatJalur = JALUR[route.params.tipe]
  const id = parseInt(route.params.id, 10)
  if (!buatJalur || !id) {
    status.value = 'tidak-dikenal'
    return
  }
  status.value = 'proses'
  const ok = await downloadFile(buatJalur(id), `${route.params.tipe}-${id}`)
  status.value = ok ? 'selesai' : 'gagal'
}

onMounted(unduh)
</script>
