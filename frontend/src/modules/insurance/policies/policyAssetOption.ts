import type { AssetSearchResult } from '../../../shared/api/assets.api'
import type { SearchableSelectOption } from '../../../shared/components/forms/SearchableSelect'
import type { PolicyAsset } from '../../../shared/types'
import { buildAssetIdentifiers, type AssetIdentifierInput } from '../../../shared/utils/assetMetadata'

// Activo tal como lo necesita el selector: identidad + datos con los que se
// arman los identificadores visibles. Sirve tanto para un resultado de
// /assets/search como para el activo ya guardado en una línea de la póliza,
// así la fila se ve igual en el desplegable, al seleccionar y al editar.
export interface PolicyAssetOption extends AssetIdentifierInput {
  status?: string
}

export function searchResultToPolicyAssetOption(asset: AssetSearchResult): PolicyAssetOption {
  return {
    id: asset.id,
    name: asset.name,
    code: asset.code,
    status: asset.status,
    assetType: asset.assetType,
    metadata: asset.metadata,
    brand: asset.brand,
    model: asset.model,
    serialNumber: asset.serialNumber,
    fixedAssetCode: asset.fixedAssetCode,
    fixedAssetName: asset.fixedAssetName,
  }
}

// Activo persistido en una línea de cobertura (detalle de póliza) → misma
// forma que un resultado de búsqueda. internalCode viene '' cuando el activo
// no tiene código asignado; se normaliza a null para el fallback por id.
export function policyAssetToOption(asset: PolicyAsset): PolicyAssetOption {
  return {
    id: asset.id,
    name: asset.name,
    code: asset.internalCode || null,
    status: asset.status,
    assetType: asset.assetType,
    metadata: asset.metadata,
    brand: asset.brand,
    model: asset.model,
    serialNumber: asset.serialNumber,
    fixedAssetCode: asset.fixedAssetCode,
    fixedAssetName: asset.fixedAssetName,
  }
}

export function toPolicyAssetSelectOption(asset: PolicyAssetOption, plate?: string | null): SearchableSelectOption {
  return {
    value: asset.id,
    label: asset.name,
    sublabel: asset.status === 'vendido' ? 'Vendido' : undefined,
    detail: buildAssetIdentifiers(asset).join(' · '),
    keywords: [plate, asset.assetType, asset.fixedAssetCode, asset.fixedAssetName].filter(Boolean).join(' '),
  }
}
