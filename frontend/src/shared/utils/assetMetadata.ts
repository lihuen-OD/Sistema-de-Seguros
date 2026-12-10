import type { AssetCategory, Silo } from '../types'
import { CATEGORY_LABEL } from '../constants/asset-categories'
import { assetInternalCode } from './assetCode'

// Subconjunto de campos de formulario que buildMetadata necesita — tanto
// AssetNewPage como AssetEditPage tienen estos mismos campos (con más nombres
// propios de cada uno, que no hacen falta acá).
export interface AssetMetadataFormFields {
  chassisNumber: string
  plate: string
  engineNumber: string
  color: string
  fuelType: string
  powerHp: string
  cutWidth: string
  tankCapacity: string
  workWidth: string
  implementType: string
  surfaceM2: string
  buildingPurpose: string
  constructionType: string
  floors: string
  constructionYear: string
  address: string
  surfaceHa: string
  province: string
  locality: string
  cadastralReference: string
  landUse: string
  irrigatedSurfaceHa: string
  forestedSurfaceHa: string
  infraType: string
  infraCapacityTons: string
  infraContent: string
  technicalSpec: string
}

// Igual que EstBuilding (modules/assets/components/EstBuildingsSection.tsx) —
// se redeclara acá en vez de importarla para no crear una dependencia de
// shared/ hacia un componente de módulo; cualquier EstBuilding real ya
// cumple esta forma.
export interface AssetMetadataBuilding {
  name: string
  surfaceM2: string
  purpose: string
  constructionType: string
  constructionYear: string
}

// Categorías reusadas tanto por buildMetadata (qué campos persistir) como por
// buildAssetDifferentiator (qué campo mostrar para diferenciar) — una sola
// lista evita que las dos clasificaciones se desincronicen.
export const VEHICLE_TYPES = ['vehiculo', 'camioneta', 'camion', 'moto', 'transporte_pasajeros']
export const HEAVY_MACHINERY_TYPES = ['tractor', 'cosechadora', 'pulverizadora']

// Mapea la categoría de activo a su metadata específica (Asset.metadata,
// JSON libre) — misma lógica que antes vivía duplicada en AssetNewPage.tsx y
// AssetEditPage.tsx. Devuelve solo los campos con valor (nunca claves vacías).
export function buildMetadata(
  category: AssetCategory | '',
  form: AssetMetadataFormFields,
  buildings: AssetMetadataBuilding[],
  silos: Silo[],
): Record<string, unknown> {
  const opt = (v: string) => v.trim() || undefined
  const num = (v: string) => v ? parseFloat(v) : undefined
  const int = (v: string) => v ? parseInt(v, 10) : undefined

  if (VEHICLE_TYPES.includes(category)) {
    return {
      ...(opt(form.chassisNumber) && { chassisNumber: form.chassisNumber.trim() }),
      ...(opt(form.plate) && { plate: form.plate.trim() }),
      ...(opt(form.engineNumber) && { engineNumber: form.engineNumber.trim() }),
      ...(opt(form.color) && { color: form.color.trim() }),
      ...(opt(form.fuelType) && { fuelType: form.fuelType }),
    }
  }
  if (HEAVY_MACHINERY_TYPES.includes(category)) {
    return {
      ...(opt(form.plate) && { plate: form.plate.trim() }),
      ...(opt(form.engineNumber) && { engineNumber: form.engineNumber.trim() }),
      ...(num(form.powerHp) !== undefined && { powerHp: num(form.powerHp) }),
      ...(num(form.cutWidth) !== undefined && { cutWidth: num(form.cutWidth) }),
      ...(num(form.tankCapacity) !== undefined && { tankCapacity: num(form.tankCapacity) }),
      ...(num(form.workWidth) !== undefined && { workWidth: num(form.workWidth) }),
    }
  }
  if (category === 'implemento') {
    return {
      ...(opt(form.plate) && { plate: form.plate.trim() }),
      ...(opt(form.implementType) && { implementType: form.implementType }),
      ...(num(form.workWidth) !== undefined && { workWidth: num(form.workWidth) }),
    }
  }
  if (category === 'edificio') {
    return {
      ...(num(form.surfaceM2) !== undefined && { surfaceM2: num(form.surfaceM2) }),
      ...(opt(form.buildingPurpose) && { buildingPurpose: form.buildingPurpose }),
      ...(opt(form.constructionType) && { constructionType: form.constructionType.trim() }),
      ...(int(form.floors) !== undefined && { floors: int(form.floors) }),
      ...(int(form.constructionYear) !== undefined && { constructionYear: int(form.constructionYear) }),
      ...(opt(form.address) && { address: form.address.trim() }),
    }
  }
  if (category === 'establecimiento') {
    return {
      ...(num(form.surfaceHa) !== undefined && { surfaceHa: num(form.surfaceHa) }),
      ...(opt(form.province) && { province: form.province }),
      ...(opt(form.locality) && { locality: form.locality.trim() }),
      ...(opt(form.address) && { address: form.address.trim() }),
      ...(buildings.length > 0 && {
        buildings: buildings.map((b) => ({
          name: b.name,
          ...(b.surfaceM2 && { surfaceM2: parseFloat(b.surfaceM2) }),
          ...(b.purpose && { purpose: b.purpose }),
          ...(b.constructionType && { constructionType: b.constructionType }),
          ...(b.constructionYear && { constructionYear: parseInt(b.constructionYear, 10) }),
        })),
      }),
      ...(silos.length > 0 && {
        silos: silos.map((s) => ({ capacityTons: s.capacityTons, content: s.content })),
      }),
    }
  }
  if (category === 'campo_terreno') {
    return {
      ...(num(form.surfaceHa) !== undefined && { surfaceHa: num(form.surfaceHa) }),
      ...(opt(form.province) && { province: form.province }),
      ...(opt(form.locality) && { locality: form.locality.trim() }),
      ...(opt(form.address) && { address: form.address.trim() }),
      ...(opt(form.cadastralReference) && { cadastralReference: form.cadastralReference.trim() }),
      ...(opt(form.landUse) && { landUse: form.landUse }),
      ...(num(form.irrigatedSurfaceHa) !== undefined && { irrigatedSurfaceHa: num(form.irrigatedSurfaceHa) }),
      ...(num(form.forestedSurfaceHa) !== undefined && { forestedSurfaceHa: num(form.forestedSurfaceHa) }),
    }
  }
  if (category === 'infraestructura') {
    return {
      ...(opt(form.infraType) && { infraType: form.infraType }),
      ...(num(form.infraCapacityTons) !== undefined && { infraCapacityTons: num(form.infraCapacityTons) }),
      ...(opt(form.infraContent) && { infraContent: form.infraContent }),
      ...(opt(form.technicalSpec) && { technicalSpec: form.technicalSpec.trim() }),
      ...(silos.length > 0 && {
        silos: silos.map((s) => ({ capacityTons: s.capacityTons, content: s.content })),
      }),
    }
  }
  if (['equipo', 'maquinaria'].includes(category)) {
    return {
      ...(opt(form.technicalSpec) && { technicalSpec: form.technicalSpec.trim() }),
    }
  }
  return {}
}

interface AssetLabelFallback {
  brand?: string | null
  model?: string | null
}

// assetType es String libre en el schema (no enum) — datos cargados fuera
// del flujo normal de alta (import, seed, catálogo viejo) pueden traer la
// etiqueta visible ("Transporte de pasajeros") en vez de la clave interna
// ("transporte_pasajeros"), con o sin acentos/mayúsculas/espacios. Mismo
// enfoque que normalizeAssetType en el backend
// (backend/src/modules/fire-extinguishers/asset-type-classification.ts):
// se resuelve contra el propio CATEGORY_LABEL (única fuente de verdad
// clave↔etiqueta) en vez de adivinar variantes categoría por categoría —
// buildMetadata no lo necesita porque solo recibe la clave interna, siempre
// controlada por el <select> del formulario de alta/edición.
const ASSET_TYPE_ACCENTS: Record<string, string> = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ü: 'u', ñ: 'n' }

function normalizeAssetTypeValue(value: string): string {
  const lower = value.toLowerCase()
  let result = ''
  for (const ch of lower) result += ASSET_TYPE_ACCENTS[ch] ?? ch
  return result.replace(/[^a-z0-9]/g, '')
}

const CATEGORY_BY_NORMALIZED_VALUE: Record<string, AssetCategory> = Object.fromEntries(
  (Object.entries(CATEGORY_LABEL) as [AssetCategory, string][]).flatMap(([key, label]) => [
    [normalizeAssetTypeValue(key), key],
    [normalizeAssetTypeValue(label), key],
  ]),
)

function resolveAssetCategory(assetType: string): AssetCategory | undefined {
  return CATEGORY_BY_NORMALIZED_VALUE[normalizeAssetTypeValue(assetType)]
}

// Lado lectura de la misma clasificación por assetType que buildMetadata usa
// del lado escritura — dado que Asset.metadata es JSON libre sin columnas
// dedicadas por tipo, decide qué dato mostrar para diferenciar activos que
// comparten nombre o Bien de Uso (que no es único por activo, ver
// PolicySelector.tsx). Devuelve null si el activo no tiene cargado ningún
// dato específico de su tipo — a propósito no cae a un código interno como
// último recurso: un código autogenerado (ACT-XXXXX) no es un dato útil para
// identificar el activo a simple vista, mejor no mostrar nada de más.
export function buildAssetDifferentiator(
  assetType: string,
  metadata: Record<string, unknown> | null | undefined,
  fallback: AssetLabelFallback = {},
): string | null {
  const meta = metadata ?? {}
  const category = resolveAssetCategory(assetType)
  const str = (key: string) => (typeof meta[key] === 'string' && meta[key] ? (meta[key] as string) : undefined)

  if (category && [...VEHICLE_TYPES, ...HEAVY_MACHINERY_TYPES, 'implemento'].includes(category)) {
    const plate = str('plate')
    if (plate) return `Patente ${plate}`
    const chassis = str('chassisNumber')
    return chassis ? `Chasis ${chassis}` : null
  }
  if (category === 'edificio') return str('address') ?? null
  if (category === 'establecimiento' || category === 'campo_terreno') {
    const localityProvince = [str('locality'), str('province')].filter(Boolean).join(', ')
    return localityProvince || str('cadastralReference') || null
  }
  if (category === 'equipo' || category === 'maquinaria' || category === 'infraestructura') return str('technicalSpec') ?? null
  if (category === 'carga_animal') {
    const especieRaza = [fallback.brand, fallback.model].filter(Boolean).join(' · ')
    return especieRaza || null
  }
  return null
}

export interface AssetLabelInput {
  name: string
  assetType: string
  metadata?: Record<string, unknown> | null
  brand?: string | null
  model?: string | null
  fixedAssetName?: string | null
}

// Label completo a mostrar en selectores/listas de activos — nombre +
// diferenciador (patente u otro dato según el tipo, si está cargado) + Bien
// de Uso, omitiendo los segmentos que falten. Usado en PolicySelector.tsx y
// DocumentDetailPage.tsx (selector y detalle de "Pólizas Asociadas" en Documentos).
export function buildAssetLabel(asset: AssetLabelInput): string {
  const diff = buildAssetDifferentiator(asset.assetType, asset.metadata, { brand: asset.brand, model: asset.model })
  const label = diff ? `${asset.name} — ${diff}` : asset.name
  return asset.fixedAssetName ? `${label} · ${asset.fixedAssetName}` : label
}

// ── Identificadores para selectores ──────────────────────────────────────────
// A diferencia de buildAssetDifferentiator (un solo dato, para un label de una
// línea), devuelve hasta MAX_IDENTIFIERS datos reales del activo para
// mostrarlos DEBAJO del nombre (selector de activos de las pólizas). Reglas:
// - solo valores realmente cargados (nunca vacíos ni inventados);
// - prioridad según la categoría (misma clasificación que buildMetadata);
// - se omite lo que ya figura en el nombre (ej. la patente en "Hilux AB123CD"),
//   salvo que no quede ningún otro dato real;
// - sin identificadores reales → Bien de Uso; código interno como último recurso.
// Prioridades ajustadas con la carga real de producción (2026-12): vehículos
// tienen patente/marca/modelo/chasis casi siempre; maquinaria e implementos,
// marca/serie/patente; inmuebles, casi nada (por eso el fallback).

export interface AssetIdentifierInput {
  id: string
  name: string
  code: string | null
  assetType: string
  metadata?: Record<string, unknown> | null
  brand?: string | null
  model?: string | null
  serialNumber?: string | null
  fixedAssetCode?: string | null
  fixedAssetName?: string | null
}

const MAX_IDENTIFIERS = 3
// Por debajo de este largo, "aparece en el nombre" da falsos positivos
// (un modelo "A" o "1" está contenido en casi cualquier nombre).
const MIN_DEDUP_LENGTH = 3
const MACHINERY_WITH_SERIAL = [...HEAVY_MACHINERY_TYPES, 'implemento']

function compact(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9áéíóúüñ]/g, '')
}

function cleanText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed || null
}

export function buildAssetIdentifiers(asset: AssetIdentifierInput): string[] {
  const meta = asset.metadata ?? {}
  const metaText = (key: string) => cleanText(meta[key])
  const nameKey = compact(asset.name)
  const inName = (value: string) => {
    const key = compact(value)
    return key.length >= MIN_DEDUP_LENGTH && nameKey.includes(key)
  }

  const brand = cleanText(asset.brand)
  const model = cleanText(asset.model)
  const serial = cleanText(asset.serialNumber)
  const plate = metaText('plate')
  const chassis = metaText('chassisNumber')

  // [texto mostrado, valor contra el que se compara con el nombre]
  const candidates: [string, string][] = []
  const add = (value: string | null, prefix = '') => { if (value) candidates.push([`${prefix}${value}`, value]) }
  // Marca y modelo se evalúan por separado: "TRACTOR CASE FARMAL 130" ya dice
  // la marca, pero el modelo sigue siendo un dato útil.
  const addBrandModel = () => {
    const parts = [brand, model].filter((p): p is string => !!p)
    const visible = parts.filter((p) => !inName(p))
    if (visible.length > 0) candidates.push([visible.join(' '), visible.join(' ')])
    else if (parts.length > 0) candidates.push([parts.join(' '), parts.join(' ')])
  }

  const category = resolveAssetCategory(asset.assetType)
  if (category && VEHICLE_TYPES.includes(category)) {
    add(plate, 'Patente ')
    addBrandModel()
    // El chasis solo suma si la patente falta o ya está en el nombre.
    if (!plate || inName(plate)) add(chassis, 'Chasis ')
  } else if (category && MACHINERY_WITH_SERIAL.includes(category)) {
    addBrandModel()
    add(serial, 'Serie ')
    add(plate, 'Patente ')
  } else if (category === 'equipo' || category === 'maquinaria' || category === 'infraestructura') {
    add(serial, 'Serie ')
    addBrandModel()
    add(metaText('technicalSpec'))
  } else if (category === 'edificio') {
    add(metaText('address'))
  } else if (category === 'establecimiento' || category === 'campo_terreno') {
    add([metaText('locality'), metaText('province')].filter(Boolean).join(', ') || null)
    add(metaText('cadastralReference'), 'Catastro ')
  } else if (category === 'carga_animal') {
    // Carga animal: marca/modelo = especie/raza (ver AssetNewPage).
    add(brand)
    add(model)
  } else {
    add(serial, 'Serie ')
    addBrandModel()
    add(plate, 'Patente ')
  }

  const unique = candidates.filter(([text], i) => candidates.findIndex(([t]) => t === text) === i)
  const notInName = unique.filter(([, value]) => !inName(value))
  if (notInName.length > 0) return notInName.slice(0, MAX_IDENTIFIERS).map(([text]) => text)

  const fixedAssetCode = cleanText(asset.fixedAssetCode)
  const fixedAssetName = cleanText(asset.fixedAssetName)
  if (fixedAssetCode || fixedAssetName) {
    const fixedAsset = [fixedAssetCode && `Bien de uso ${fixedAssetCode}`, fixedAssetName && !inName(fixedAssetName) ? fixedAssetName : null]
      .filter((p): p is string => !!p)
    if (fixedAsset.length > 0) return fixedAsset
  }
  // Datos reales que ya figuran en el nombre: mejor repetirlos que mostrar un
  // código autogenerado, que no identifica el activo a simple vista.
  if (unique.length > 0) return unique.slice(0, MAX_IDENTIFIERS).map(([text]) => text)
  return [assetInternalCode({ id: asset.id, code: asset.code })]
}
