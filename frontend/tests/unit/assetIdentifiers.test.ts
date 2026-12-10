import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildAssetIdentifiers, type AssetIdentifierInput } from '../../src/shared/utils/assetMetadata'

function makeAsset(overrides: Partial<AssetIdentifierInput> = {}): AssetIdentifierInput {
  return {
    id: 'a1b2c3d4-0000-4000-8000-000000000001',
    name: 'Activo de prueba',
    code: 'ACT-00042',
    assetType: 'Camioneta',
    metadata: null,
    brand: null,
    model: null,
    serialNumber: null,
    fixedAssetCode: null,
    fixedAssetName: null,
    ...overrides,
  }
}

test('vehículo: patente, marca y modelo; sin chasis cuando la patente ya identifica', () => {
  const ids = buildAssetIdentifiers(makeAsset({
    name: 'Camioneta de campo',
    metadata: { plate: 'AB123CD', chassisNumber: '8AJFA22G1J0000001' },
    brand: 'Toyota',
    model: 'Hilux SRV',
  }))
  assert.deepEqual(ids, ['Patente AB123CD', 'Toyota Hilux SRV'])
})

test('vehículo: la patente que ya está en el nombre no se repite y entra el chasis', () => {
  const ids = buildAssetIdentifiers(makeAsset({
    name: 'HILUX AB 123 CD',
    assetType: 'vehiculo',
    metadata: { plate: 'AB123CD', chassisNumber: '8AJFA22G1J0000001' },
    brand: 'Toyota',
    model: 'Hilux SRV',
  }))
  assert.deepEqual(ids, ['Toyota Hilux SRV', 'Chasis 8AJFA22G1J0000001'])
})

test('vehículo sin patente: muestra el chasis', () => {
  const ids = buildAssetIdentifiers(makeAsset({
    assetType: 'Moto',
    name: 'Moto Honda',
    metadata: { chassisNumber: 'CH-99' },
    brand: 'Honda',
    model: 'XR 150',
  }))
  // La marca ya está en el nombre: queda solo el modelo.
  assert.deepEqual(ids, ['XR 150', 'Chasis CH-99'])
})

test('maquinaria: marca/modelo, número de serie y patente, omitiendo la marca del nombre', () => {
  const ids = buildAssetIdentifiers(makeAsset({
    name: 'TRACTOR CASE FARMAL 130',
    assetType: 'Tractor',
    brand: 'Case',
    model: 'Farmall 130A',
    serialNumber: 'JJF123456',
    metadata: { plate: 'BC-456', engineNumber: 'MOT-1' },
  }))
  assert.deepEqual(ids, ['Farmall 130A', 'Serie JJF123456', 'Patente BC-456'])
})

test('implemento sin modelo: marca y serie', () => {
  const ids = buildAssetIdentifiers(makeAsset({ name: 'Sembradora 1', assetType: 'Implemento', brand: 'Agrometal', serialNumber: 'S-77' }))
  assert.deepEqual(ids, ['Agrometal', 'Serie S-77'])
})

test('sin identificadores reales: usa el bien de uso antes que el código interno', () => {
  const ids = buildAssetIdentifiers(makeAsset({
    name: 'Tractor viejo',
    assetType: 'Tractor',
    fixedAssetCode: 'BU-062',
    fixedAssetName: 'Tractores',
  }))
  assert.deepEqual(ids, ['Bien de uso BU-062', 'Tractores'])
})

test('sin identificadores ni bien de uso: código interno como último recurso', () => {
  assert.deepEqual(buildAssetIdentifiers(makeAsset({ assetType: 'Edificio', name: 'Galpón norte' })), ['ACT-00042'])
  assert.deepEqual(
    buildAssetIdentifiers(makeAsset({ assetType: 'Edificio', name: 'Galpón norte', code: null })),
    ['ACT-A1B2C3D4'],
  )
})

test('nunca muestra valores vacíos o en blanco', () => {
  const ids = buildAssetIdentifiers(makeAsset({
    assetType: 'Camión',
    metadata: { plate: '   ', chassisNumber: '' },
    brand: ' ',
    model: '',
    fixedAssetCode: '  ',
  }))
  assert.deepEqual(ids, ['ACT-00042'])
})

test('todos los datos ya figuran en el nombre: prefiere el bien de uso a repetirlos', () => {
  const ids = buildAssetIdentifiers(makeAsset({
    name: 'Ford Ranger AB123CD',
    metadata: { plate: 'AB123CD' },
    brand: 'Ford',
    model: 'Ranger',
    fixedAssetCode: 'BU-010',
  }))
  assert.deepEqual(ids, ['Bien de uso BU-010'])
})

test('todos los datos en el nombre y sin bien de uso: los repite antes que el código', () => {
  const ids = buildAssetIdentifiers(makeAsset({ name: 'Ford Ranger AB123CD', metadata: { plate: 'AB123CD' }, brand: 'Ford', model: 'Ranger' }))
  assert.deepEqual(ids, ['Patente AB123CD', 'Ford Ranger'])
})

test('inmuebles: dirección del edificio y localidad/provincia del establecimiento', () => {
  assert.deepEqual(
    buildAssetIdentifiers(makeAsset({ assetType: 'edificio', name: 'Oficinas', metadata: { address: 'Ruta 5 km 120' } })),
    ['Ruta 5 km 120'],
  )
  assert.deepEqual(
    buildAssetIdentifiers(makeAsset({ assetType: 'Establecimiento', name: 'La Cañada', metadata: { locality: 'Lobos', province: 'Buenos Aires' } })),
    ['Lobos, Buenos Aires'],
  )
})

test('limita a tres identificadores', () => {
  const ids = buildAssetIdentifiers(makeAsset({
    assetType: 'equipo',
    name: 'Generador',
    serialNumber: 'G-1',
    brand: 'Cat',
    model: 'C9',
    metadata: { technicalSpec: '250 kVA' },
  }))
  assert.equal(ids.length, 3)
  assert.deepEqual(ids, ['Serie G-1', 'Cat C9', '250 kVA'])
})
