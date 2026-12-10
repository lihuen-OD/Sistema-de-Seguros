import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { assetQueries } from '../../../shared/api/assets.api'
import { SearchableSelect } from '../../../shared/components/forms/SearchableSelect'
import {
  searchResultToPolicyAssetOption,
  toPolicyAssetSelectOption,
  type PolicyAssetOption,
} from './policyAssetOption'

interface PolicyAssetRemoteSelectProps {
  value: string
  usedAssetIds: Set<string>
  /** Recibe el activo completo elegido (undefined al limpiar la selección). */
  onChange: (assetId: string, asset?: PolicyAssetOption) => void
  initialOption?: PolicyAssetOption
  disabled?: boolean
}

export function PolicyAssetRemoteSelect({
  value,
  usedAssetIds,
  onChange,
  initialOption,
  disabled,
}: PolicyAssetRemoteSelectProps) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [selectedAsset, setSelectedAsset] = useState<PolicyAssetOption | undefined>(initialOption)
  const { data: assets = [], isFetching } = useQuery({
    ...assetQueries.search({ q: search || undefined, limit: 20, selectedId: value || undefined }),
    enabled: open,
  })

  const { options, assetsById } = useMemo(() => {
    const byId = new Map<string, PolicyAssetOption>()
    const remoteOptions = assets
      .filter((asset) => asset.id === value || !usedAssetIds.has(asset.id))
      .map((asset) => {
        const option = searchResultToPolicyAssetOption(asset)
        byId.set(asset.id, option)
        return toPolicyAssetSelectOption(option, asset.plate)
      })
    const known = selectedAsset?.id === value ? selectedAsset : initialOption?.id === value ? initialOption : undefined
    if (!value || byId.has(value) || !known) return { options: remoteOptions, assetsById: byId }
    byId.set(known.id, known)
    return { options: [toPolicyAssetSelectOption(known), ...remoteOptions], assetsById: byId }
  }, [assets, initialOption, selectedAsset, usedAssetIds, value])

  return (
    <SearchableSelect
      options={options}
      value={value}
      onChange={(assetId) => {
        const asset = assetsById.get(assetId)
        setSelectedAsset(asset)
        onChange(assetId, asset)
      }}
      onSearchChange={setSearch}
      onOpenChange={setOpen}
      loading={open && isFetching}
      disabled={disabled}
      placeholder="Seleccionar activo…"
      searchPlaceholder="Buscar por nombre, código, patente, serie, chasis, motor o bien de uso…"
      noResultsMessage="No se encontraron activos activos o vendidos"
    />
  )
}
