<script setup lang="ts">
// A glTF model (.glb, .gltf) drawn in 3D: drag to turn, wheel to zoom, right-drag to move. Loaded only when a model is
// opened (three.js is large). Draws when something changed, not all the time. The model is data: nothing in it runs.
import { Box3, LoadingManager, NeutralToneMapping, PerspectiveCamera, PMREMGenerator, Scene, Vector3, WebGLRenderer } from 'three'
import type { Object3D } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

const props = defineProps<{ src: string, name: string }>()
const host = useTemplateRef<HTMLElement>('host')
const loading = ref(true)
const error = ref('')

let renderer: WebGLRenderer | null = null
let controls: OrbitControls | null = null
let model: Object3D | null = null
let resize: ResizeObserver | null = null
let seq = 0
const scene = new Scene()
const camera = new PerspectiveCamera(40, 1, 0.01, 1000)
const draw = () => renderer?.render(scene, camera)

// A model may point at other files: only its own folder (the preview URL) and what is embedded in it, never the web.
const manager = new LoadingManager()
manager.setURLModifier((url) => {
  const u = new URL(url, location.href)
  if (u.protocol === 'blob:' || u.protocol === 'data:' || (u.origin === location.origin && u.pathname.startsWith('/preview/'))) return url
  return 'data:,'
})
manager.onLoad = draw

function drop(o: Object3D | null) {
  if (!o) return
  scene.remove(o)
  o.traverse((n: any) => {
    n.geometry?.dispose()
    for (const m of [n.material].flat().filter(Boolean)) {
      for (const v of Object.values(m) as any[]) if (v?.isTexture) v.dispose()
      m.dispose()
    }
  })
}

/** Whole model in view, a little from the side and above. */
function frame() {
  if (!model || !controls) return
  const box = new Box3().setFromObject(model)
  const size = box.getSize(new Vector3()).length() || 1
  const centre = box.getCenter(new Vector3())
  camera.near = size / 100
  camera.far = size * 20
  camera.position.copy(centre).add(new Vector3(0.35, 0.2, 1).normalize().multiplyScalar(size * 1.5 / Math.min(1, camera.aspect)))
  camera.updateProjectionMatrix()
  controls.target.copy(centre)
  controls.update()
  draw()
}

async function load() {
  const mine = ++seq
  loading.value = true
  error.value = ''
  try {
    const gltf = await new GLTFLoader(manager).loadAsync(props.src)
    if (mine !== seq || !renderer) { drop(gltf.scene); return }
    const first = !model
    drop(model)
    model = gltf.scene
    scene.add(model)
    // A reload (Claude exported it again) keeps the view you turned to.
    if (first) frame()
    else draw()
  } catch (e: any) {
    // shortcut: no Draco/KTX2 decoders, so a compressed export shows this message; add DRACOLoader when one is needed.
    if (mine === seq) error.value = /DRACO|KTX2|meshopt/i.test(e?.message ?? '') ? tr('This model is compressed (Draco, meshopt or KTX2), which the viewer can\'t read. Export it without compression.') : tr('Could not show this model: {error}', { error: e?.message || tr('unknown error') })
  } finally {
    if (mine === seq) loading.value = false
  }
}

onMounted(() => {
  const el = host.value!
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true })
  } catch {
    loading.value = false
    error.value = tr('3D (WebGL) is not available in this browser.')
    return
  }
  renderer.toneMapping = NeutralToneMapping // keeps the material's own colours (no wash-out)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.domElement.setAttribute('role', 'img')
  renderer.domElement.setAttribute('aria-label', tr('3D view of {name}', { name: props.name }))
  el.prepend(renderer.domElement)
  const pmrem = new PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  pmrem.dispose()
  controls = new OrbitControls(camera, renderer.domElement)
  controls.addEventListener('change', draw)
  resize = new ResizeObserver(() => {
    if (!renderer || !el.clientWidth || !el.clientHeight) return
    renderer.setSize(el.clientWidth, el.clientHeight)
    camera.aspect = el.clientWidth / el.clientHeight
    camera.updateProjectionMatrix()
    draw()
  })
  resize.observe(el)
  load()
})
watch(() => props.src, load)
onBeforeUnmount(() => {
  seq++
  resize?.disconnect()
  controls?.dispose()
  drop(model)
  scene.environment?.dispose()
  renderer?.dispose()
  renderer?.forceContextLoss()
  renderer = null
})
</script>

<template>
  <div ref="host" class="relative w-full h-full overflow-hidden bg-elevated [&>canvas]:block">
    <p v-if="error" class="absolute inset-0 grid place-items-center p-6 text-center text-sm text-error bg-elevated">{{ error }}</p>
    <p v-else-if="loading" class="absolute inset-0 grid place-items-center text-sm text-muted">{{ tr('Loading the model…') }}</p>
    <div v-else class="absolute left-2 bottom-2 right-2 flex items-center gap-2 text-[11px] text-dimmed pointer-events-none">
      <UButton size="xs" color="neutral" variant="subtle" icon="i-lucide-scan-eye" :label="tr('Reset view')" class="pointer-events-auto" @click="frame" />
      <span class="truncate">{{ tr('Drag to turn · wheel to zoom · right-drag to move') }}</span>
    </div>
  </div>
</template>
