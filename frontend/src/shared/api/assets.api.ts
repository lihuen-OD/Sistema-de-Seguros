import { queryOptions } from '@tanstack/react-query'
import { apiClient } from './client'
import { triggerBlobDownload } from '../utils/downloadFile'
import type { Asset, AssetAttachment, AssetPledge, AssetStatus, AssetStatusHistory, Building, Currency } from '../types'
import { fetchAllPages, type CompleteList, type ListSortParams, type ListSummaryParams, type PaginatedResult } from './pagination'
import { assetInternalCode } from '../utils/assetCode'

interface BackendCompany { id: string; name: string; cuit: string }
interface BackendCostCenter { id: string; name: string; code: string | null }
interface BackendAllocation {
  id: string; assetId?: string
  companyId: string; company?: BackendCompany
  costCenterId: string; costCenter?: BackendCostCenter
  percentage: number
}
interface BackendValueHistory {
  id: string; assetId: string; date: string; value: number
  valueArs: number | null
  valueUsd: number | null
  type: string; note: string | null
}
interface BackendFixedAssetRef { id: string; code: string; name: string }
interface BackendAsset {
  id: string; code: string | null; name: string; assetType: string
  status: string | null; fixedAssetId: string | null; fixedAsset: BackendFixedAssetRef | null
  brand: string | null; model: string | null
  year: number | null; serialNumber: string | null
  purchaseDate: string | null; dischargeDate: string | null; saleDate: string | null
  purchaseValue: number | null
  currentValue: number | null; patrimonialValueNew: number | null
  currency: string; exchangeRate: number
  currentValueArs: number | null; currentValueUsd: number | null
  patrimonialValueNewArs: number | null; patrimonialValueNewUsd: number | null
  location: string | null; mapsUrl: string | null
  productiveUnit: string | null; area: string | null
  description: string | null; metadata: Record<string, unknown> | null
  isActive: boolean; fireExtinguisherAuditable: boolean; insuranceAuditable: boolean; pledgeEligible: boolean; createdAt: string; updatedAt: string
  allocations: BackendAllocation[]
  valueHistory?: BackendValueHistory[]
  _count?: { attachments: number; fireExtinguishers: number }
}
interface BackendAttachment {
  id: string; assetId: string; name: string; description: string | null; fileType: string
  fileSize: string; fileUrl: string; expirationDate: string | null; uploadedAt: string; uploadedBy: string
}
interface Paginated<T> { data: T[]; pagination: { total: number; page: number; limit: number; totalPages: number } }

export interface AssetSearchResult {
  id: string
  name: string
  code: string | null
  status: AssetStatus
  assetType: string
  plate: string | null
  brand: string | null
  model: string | null
  serialNumber: string | null
  /** Solo claves identificatorias (patente, chasis, dirección, localidad…) — ver asset-search.ts. */
  metadata: Record<string, string>
  fixedAssetCode: string | null
  fixedAssetName: string | null
}

function parseCoordinatesFromMapsUrl(url: string | null | undefined): { lat: number; lng: number } | undefined {
  if (!url) return undefined
  const match = url.match(/@(-?\d+\.?\d*),(-?\d+\.?\d*)/)
  if (!match) return undefined
  return { lat: parseFloat(match[1]), lng: parseFloat(match[2]) }
}

function mapAsset(b: BackendAsset): Asset {
  const primary = b.allocations[0]
  const meta = (b.metadata ?? {}) as Record<string, unknown>
  return {
    id: b.id,
    internalCode: assetInternalCode(b),
    fixedAssetId: b.fixedAssetId,
    fixedAsset: b.fixedAsset,
    name: b.name,
    assetType: b.assetType,
    brand: b.brand ?? '',
    model: b.model ?? '',
    year: b.year ?? (b.purchaseDate ? parseInt(b.purchaseDate.slice(0, 4)) : 0),
    serialNumber: b.serialNumber ?? '',
    chassisNumber: (meta.chassisNumber as string) ?? '',
    engineNumber: (meta.engineNumber as string) || undefined,
    plate: (meta.plate as string) || undefined,
    status: (b.status ?? (b.isActive ? 'activo' : 'baja')) as AssetStatus,
    // Prioriza el cierre en USD (computeDualAmounts, servidor) sobre el valor
    // crudo — currentValue está en la moneda que el activo tenga elegida
    // (asset.currency), así que tomarlo directo acá mostraría pesos como si
    // fueran dólares en cualquier activo cargado en ARS.
    patrimonialValueUsd: b.currentValueUsd ?? b.currentValue ?? b.purchaseValue ?? null,
    patrimonialValueNew: b.patrimonialValueNew ?? null,
    valuationDate: b.purchaseDate ? b.purchaseDate.slice(0, 10) : '',
    currency: b.currency as Currency,
    exchangeRate: b.exchangeRate,
    currentValueArs: b.currentValueArs,
    currentValueUsd: b.currentValueUsd,
    patrimonialValueNewArs: b.patrimonialValueNewArs,
    patrimonialValueNewUsd: b.patrimonialValueNewUsd,
    observations: b.description ?? '',
    mapsUrl: b.mapsUrl ?? '',
    coordinates: parseCoordinatesFromMapsUrl(b.mapsUrl),
    companyId: primary?.company?.id ?? primary?.companyId ?? '',
    costCenterId: primary?.costCenterId ?? '',
    allocations: b.allocations.map((a) => ({
      id: a.id,
      companyId: a.companyId,
      costCenterId: a.costCenterId,
      percentage: a.percentage,
    })),
    metadata: meta,
    productiveUnit: b.productiveUnit ?? '',
    area: b.area ?? '',
    photos: [],
    valueHistory: b.valueHistory
      // valueUsd viene del cierre en ambas monedas del backend (computeDualAmounts) —
      // v.value es el monto crudo tal como se cargó (puede ser ARS si esa entrada
      // se cargó en pesos), nunca se debe mostrar como si fuera USD directo.
      ? b.valueHistory.map((v) => ({ id: v.id, date: v.date.slice(0, 10), valueUsd: v.valueUsd ?? v.value, valueArs: v.valueArs ?? null, type: (v.type ?? 'real') as 'real' | 'nuevo', notes: v.note ?? undefined }))
      : undefined,
    silos: (() => {
      const metaSilos = meta.silos as Array<{ capacityTons: number; content: string }> | undefined
      if (!metaSilos || metaSilos.length === 0) return undefined
      return metaSilos.map((s, i) => ({ id: `silo-${i}`, capacityTons: s.capacityTons, content: s.content }))
    })(),
    buildings: (() => {
      const metaBuildings = meta.buildings as Array<{ name: string; surfaceM2?: number; purpose?: string; constructionType?: string; constructionYear?: number }> | undefined
      if (!metaBuildings || metaBuildings.length === 0) return undefined
      return metaBuildings.map((b, i): Building => ({ id: `building-${i}`, name: b.name, surfaceM2: b.surfaceM2, purpose: b.purpose, constructionType: b.constructionType, constructionYear: b.constructionYear }))
    })(),
    attachmentsCount: b._count?.attachments ?? 0,
    dischargeDate: b.dischargeDate ? b.dischargeDate.slice(0, 10) : null,
    saleDate: b.saleDate ? b.saleDate.slice(0, 10) : null,
    fireExtinguisherAuditable: b.fireExtinguisherAuditable,
    insuranceAuditable: b.insuranceAuditable,
    pledgeEligible: b.pledgeEligible ?? false,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
  }
}

function mapAttachment(a: BackendAttachment): AssetAttachment {
  const fileType = a.fileType as AssetAttachment['fileType']
  return {
    id: a.id, assetId: a.assetId, name: a.name,
    description: a.description ?? '', fileType, fileSize: a.fileSize,
    fileUrl: a.fileUrl,
    expirationDate: a.expirationDate ? a.expirationDate.slice(0, 10) : null,
    uploadedAt: a.uploadedAt, uploadedBy: a.uploadedBy,
  }
}

export interface AddAttachmentInput {
  file: File
  description?: string
  expirationDate?: string
}

export interface UpdateAttachmentInput {
  description?: string | null
  expirationDate?: string | null
}

export interface AddValueHistoryInput {
  value: number
  currency: Currency
  exchangeRate: number
  date: string
  type: 'real' | 'nuevo'
  note?: string
}

export interface AssetCreateInput {
  name: string
  assetType: string
  status?: string
  fireExtinguisherAuditable?: boolean
  insuranceAuditable?: boolean
  fixedAssetId?: string | null
  brand?: string
  model?: string
  year?: number
  serialNumber?: string
  purchaseDate?: string
  dischargeDate?: string | null
  saleDate?: string | null
  reactivationDate?: string | null
  currentValue?: number
  patrimonialValueNew?: number
  currency?: Currency
  exchangeRate?: number
  mapsUrl?: string
  productiveUnit?: string
  area?: string
  description?: string
  metadata?: Record<string, unknown>
  allocations: { companyId: string; costCenterId: string; percentage: number }[]
}

export interface CreateAssetPledgeInput {
  creditorName: string
  startDate: string
  endDate?: string
  notes?: string
}

export const assetsApi = {
  async search(params: { q?: string; limit?: number; selectedId?: string }): Promise<AssetSearchResult[]> {
    const res = await apiClient.get<{ data: AssetSearchResult[] }>('/assets/search', { params })
    return res.data.data
  },

  async findAll(filters?: { isActive?: boolean; assetType?: string; limit?: number }): Promise<Asset[]> {
    const res = await apiClient.get<Paginated<BackendAsset>>('/assets', { params: { limit: 200, ...filters } })
    return res.data.data.map(mapAsset)
  },

  async findById(id: string): Promise<Asset> {
    const res = await apiClient.get<{ data: BackendAsset }>(`/assets/${id}`)
    return mapAsset(res.data.data)
  },

  async create(input: AssetCreateInput): Promise<Asset> {
    const res = await apiClient.post<{ data: BackendAsset }>('/assets', input)
    return mapAsset(res.data.data)
  },

  async update(id: string, input: Partial<Omit<AssetCreateInput, 'allocations'>>): Promise<void> {
    await apiClient.put(`/assets/${id}`, input)
  },

  async replaceAllocations(id: string, allocations: { companyId: string; costCenterId: string; percentage: number }[]): Promise<void> {
    await apiClient.put(`/assets/${id}/allocations`, { allocations })
  },

  // "Dar de baja" — el activo queda inactivo, se registra en el historial y
  // se puede reactivar después. No borra nada.
  async softDelete(id: string): Promise<void> {
    await apiClient.post(`/assets/${id}/de-baja`)
  },

  // Eliminación real y permanente — mismo criterio que policiesApi.hardDelete.
  async hardDelete(id: string): Promise<void> {
    await apiClient.delete(`/assets/${id}`)
  },

  async findAttachments(assetId: string): Promise<AssetAttachment[]> {
    const res = await apiClient.get<{ data: BackendAttachment[] }>(`/assets/${assetId}/attachments`)
    return res.data.data.map(mapAttachment)
  },

  async addAttachment(assetId: string, input: AddAttachmentInput): Promise<AssetAttachment> {
    const form = new FormData()
    form.append('file', input.file)
    if (input.description) form.append('description', input.description)
    if (input.expirationDate) form.append('expirationDate', input.expirationDate)
    const res = await apiClient.post<{ data: BackendAttachment }>(
      `/assets/${assetId}/attachments`,
      form,
      { headers: { 'Content-Type': 'multipart/form-data' } },
    )
    return mapAttachment(res.data.data)
  },

  async updateAttachment(assetId: string, attachmentId: string, input: UpdateAttachmentInput): Promise<AssetAttachment> {
    const res = await apiClient.put<{ data: BackendAttachment }>(
      `/assets/${assetId}/attachments/${attachmentId}`,
      input,
    )
    return mapAttachment(res.data.data)
  },

  async deleteAttachment(assetId: string, attachmentId: string): Promise<void> {
    await apiClient.delete(`/assets/${assetId}/attachments/${attachmentId}`)
  },

  async downloadAttachment(assetId: string, attachmentId: string, filename: string): Promise<void> {
    const res = await apiClient.get(`/assets/${assetId}/attachments/${attachmentId}/download`, { responseType: 'blob' })
    triggerBlobDownload(res.data, filename)
  },

  async findStatusHistory(assetId: string): Promise<AssetStatusHistory[]> {
    const res = await apiClient.get<{ data: AssetStatusHistory[] }>(`/assets/${assetId}/status-history`)
    return res.data.data.map((h) => ({ ...h, date: h.date.slice(0, 10) }))
  },

  async findPledges(assetId: string): Promise<AssetPledge[]> {
    const res = await apiClient.get<{ data: AssetPledge[] }>(`/assets/${assetId}/pledges`)
    return res.data.data.map((pledge) => ({
      ...pledge,
      startDate: pledge.startDate.slice(0, 10),
      endDate: pledge.endDate?.slice(0, 10) ?? null,
    }))
  },

  async createPledge(assetId: string, input: CreateAssetPledgeInput): Promise<AssetPledge> {
    const res = await apiClient.post<{ data: AssetPledge }>(`/assets/${assetId}/pledges`, input)
    return res.data.data
  },

  async cancelPledge(assetId: string, pledgeId: string, cancellationReason: string): Promise<AssetPledge> {
    const res = await apiClient.patch<{ data: AssetPledge }>(`/assets/${assetId}/pledges/${pledgeId}/cancel`, {
      cancellationReason,
    })
    return res.data.data
  },

  async addValueHistory(assetId: string, input: AddValueHistoryInput): Promise<void> {
    await apiClient.post(`/assets/${assetId}/value-history`, input)
  },
}

// ── Query keys / query options (categoría B — semi-dinámico) ────────────────────
// Las keys reproducen EXACTAMENTE los arrays literales ya usados en toda la app
// (`['assets']`, `['assets', id]`, etc.) para no fragmentar cache mientras se
// migran los call sites — no se inventa un esquema nuevo de sub-namespacing.

type AssetFilters = { isActive?: boolean; assetType?: string; limit?: number }
export type AssetListFilters = AssetFilters & ListSortParams & ListSummaryParams & { page?: number; search?: string }

// GET /assets?includeSummary=true — sobre todo el resultado filtrado.
export interface AssetListSummary {
  total: number
  byStatus: Record<string, number>  // activo / baja / vendido
  activeValueUsd: number            // mismo fallback que patrimonialValueUsd (mapAsset)
}

export const assetKeys = {
  all: ['assets'] as const,
  list: (filters?: AssetFilters) => (filters ? ([...assetKeys.all, filters] as const) : assetKeys.all),
  detail: (id: string) => [...assetKeys.all, id] as const,
  attachments: (id: string) => [...assetKeys.all, id, 'attachments'] as const,
  statusHistory: (id: string) => ['asset-status-history', id] as const,
  pledges: (id: string) => [...assetKeys.all, id, 'pledges'] as const,
}

export const assetQueries = {
  search: (params: { q?: string; limit?: number; selectedId?: string }) =>
    queryOptions({
      queryKey: [...assetKeys.all, 'search', params] as const,
      queryFn: () => assetsApi.search(params),
      staleTime: 60 * 1000,
    }),
  list: (filters?: AssetFilters) =>
    queryOptions({
      queryKey: assetKeys.list(filters),
      queryFn: () => assetsApi.findAll(filters),
      staleTime: 60 * 1000,
    }),
  // Todos los activos (todas las páginas) — para tableros con totales
  // globales, que no pueden quedarse con los primeros 200 (ver fetchAllPages).
  listAll: (filters?: { isActive?: boolean }) =>
    queryOptions({
      queryKey: [...assetKeys.all, 'all', filters ?? {}] as const,
      queryFn: ({ signal }): Promise<CompleteList<Asset>> =>
        fetchAllPages(async ({ page, limit, signal }) => {
          const res = await apiClient.get<Paginated<BackendAsset>>('/assets', {
            params: { ...filters, page, limit },
            signal,
          })
          return { data: res.data.data.map(mapAsset), pagination: res.data.pagination }
        }, signal),
      staleTime: 60 * 1000,
    }),
  listPaginated: (filters: AssetListFilters) =>
    queryOptions({
      queryKey: [...assetKeys.all, 'paginated', filters] as const,
      queryFn: async (): Promise<PaginatedResult<Asset, AssetListSummary>> => {
        const res = await apiClient.get<Paginated<BackendAsset> & { summary?: AssetListSummary }>('/assets', { params: filters })
        return { data: res.data.data.map(mapAsset), pagination: res.data.pagination, summary: res.data.summary }
      },
      staleTime: 60 * 1000,
    }),
  detail: (id: string) =>
    queryOptions({
      queryKey: assetKeys.detail(id),
      queryFn: () => assetsApi.findById(id),
      staleTime: 2 * 60 * 1000,
      enabled: !!id,
    }),
  attachments: (id: string) =>
    queryOptions({
      queryKey: assetKeys.attachments(id),
      queryFn: () => assetsApi.findAttachments(id),
      staleTime: 2 * 60 * 1000,
      enabled: !!id,
    }),
  statusHistory: (id: string) =>
    queryOptions({
      queryKey: assetKeys.statusHistory(id),
      queryFn: () => assetsApi.findStatusHistory(id),
      staleTime: 2 * 60 * 1000,
      enabled: !!id,
    }),
  pledges: (id: string) =>
    queryOptions({
      queryKey: assetKeys.pledges(id),
      queryFn: () => assetsApi.findPledges(id),
      staleTime: 30 * 1000,
      refetchOnWindowFocus: true,
      enabled: !!id,
    }),
}
