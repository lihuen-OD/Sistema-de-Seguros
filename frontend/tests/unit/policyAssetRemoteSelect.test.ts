import assert from 'node:assert/strict'
import { test } from 'node:test'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { JSDOM } from 'jsdom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { assetsApi, type AssetSearchResult } from '../../src/shared/api/assets.api'
import type { PolicyAsset } from '../../src/shared/types'
import { PolicyAssetRemoteSelect } from '../../src/modules/insurance/policies/PolicyAssetRemoteSelect'
import { policyAssetToOption, type PolicyAssetOption } from '../../src/modules/insurance/policies/policyAssetOption'

function makeResult(overrides: Partial<AssetSearchResult>): AssetSearchResult {
  return {
    id: 'asset-x',
    name: 'Activo',
    code: 'ACT-00001',
    status: 'activo',
    assetType: 'Camioneta',
    plate: null,
    brand: null,
    model: null,
    serialNumber: null,
    metadata: {},
    fixedAssetCode: null,
    fixedAssetName: null,
    ...overrides,
  }
}

const ranger = makeResult({
  id: 'asset-ranger', name: 'Camioneta campo', code: 'ACT-00010',
  plate: 'AB123CD', metadata: { plate: 'AB123CD' }, brand: 'Ford', model: 'Ranger XLT',
})
const tractor = makeResult({
  id: 'asset-tractor', name: 'TRACTOR CASE FARMAL 130', code: 'ACT-00021', assetType: 'Tractor',
  brand: 'Case', model: 'Farmall 130A', serialNumber: 'JJF123',
})
const used = makeResult({ id: 'asset-used', name: 'Camioneta ya usada', brand: 'Toyota', model: 'Hilux' })

async function flush() {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
}

function mount(props: {
  value: string
  usedAssetIds?: Set<string>
  initialOption?: PolicyAssetOption
  onChange?: (assetId: string, asset?: PolicyAssetOption) => void
}) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' })
  const globals = ['window', 'document', 'HTMLElement', 'Node', 'MouseEvent', 'navigator'] as const
  const allGlobals = [...globals, 'IS_REACT_ACT_ENVIRONMENT'] as const
  const previous = new Map(allGlobals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]))
  for (const name of globals) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? dom.window
        : name === 'document' ? dom.window.document
          : name === 'navigator' ? dom.window.navigator : dom.window[name],
    })
  }
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true })
  // scrollIntoView no existe en jsdom (SearchableSelect lo usa al navegar).
  dom.window.HTMLElement.prototype.scrollIntoView = () => {}

  const container = dom.window.document.createElement('div')
  dom.window.document.body.append(container)
  const root = createRoot(container)
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  act(() => {
    root.render(createElement(QueryClientProvider, { client: queryClient },
      createElement(PolicyAssetRemoteSelect, {
        value: props.value,
        usedAssetIds: props.usedAssetIds ?? new Set(),
        initialOption: props.initialOption,
        onChange: props.onChange ?? (() => {}),
      })))
  })

  return {
    container,
    dom,
    trigger: () => container.querySelector<HTMLButtonElement>('button[aria-haspopup="listbox"]')!,
    options: () => [...container.querySelectorAll<HTMLButtonElement>('[role="option"]')].slice(1),
    click(el: Element) {
      act(() => { el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
    },
    unmount() {
      act(() => root.unmount())
      queryClient.clear()
      dom.window.close()
      for (const name of allGlobals) {
        const descriptor = previous.get(name)
        if (descriptor) Object.defineProperty(globalThis, name, descriptor)
        else Reflect.deleteProperty(globalThis, name)
      }
    },
  }
}

function withSearch(results: AssetSearchResult[]) {
  const original = assetsApi.search
  const calls: unknown[] = []
  assetsApi.search = async (params) => { calls.push(params); return results }
  return { calls, restore: () => { assetsApi.search = original } }
}

test('póliza existente: el activo guardado muestra sus identificadores sin abrir el selector ni buscar', () => {
  const api = withSearch([])
  const persisted: PolicyAsset = {
    id: 'asset-tractor', internalCode: 'ACT-00021', name: 'TRACTOR CASE FARMAL 130', assetType: 'Tractor',
    status: 'vendido', brand: 'Case', model: 'Farmall 130A', serialNumber: 'JJF123', metadata: { plate: 'BC456' },
    fixedAssetCode: 'BU-062', fixedAssetName: 'Tractores',
  }
  const mounted = mount({ value: 'asset-tractor', initialOption: policyAssetToOption(persisted) })
  const text = mounted.trigger().textContent ?? ''
  assert.match(text, /TRACTOR CASE FARMAL 130/)
  assert.match(text, /Vendido/)
  assert.match(text, /Farmall 130A · Serie JJF123 · Patente BC456/)
  assert.doesNotMatch(text, /ACT-00021/, 'con identificadores reales no se muestra el código interno')
  assert.equal(api.calls.length, 0, 'no debe consultar el backend hasta que se abra')
  mounted.unmount()
  api.restore()
})

test('desplegable: identificadores debajo del nombre, excluye activos ya usados y selecciona por ID', async () => {
  const api = withSearch([ranger, tractor, used])
  const picked: [string, PolicyAssetOption | undefined][] = []
  const mounted = mount({
    value: '',
    usedAssetIds: new Set(['asset-used']),
    onChange: (assetId, asset) => picked.push([assetId, asset]),
  })

  mounted.click(mounted.trigger())
  await flush()

  const rows = mounted.options()
  assert.deepEqual(rows.map((row) => row.querySelector('span > span')?.textContent), ['Camioneta campo', 'TRACTOR CASE FARMAL 130'])
  assert.match(rows[0].textContent ?? '', /Patente AB123CD · Ford Ranger XLT/)
  assert.match(rows[1].textContent ?? '', /Farmall 130A · Serie JJF123/)
  assert.ok(!(mounted.container.textContent ?? '').includes('Camioneta ya usada'), 'un activo de otra línea no se ofrece')

  mounted.click(rows[1])
  assert.equal(picked.length, 1)
  assert.equal(picked[0][0], 'asset-tractor', 'la selección sigue siendo por ID')
  assert.equal(picked[0][1]?.serialNumber, 'JJF123', 'el activo completo vuelve al formulario')
  mounted.unmount()
  api.restore()
})

test('el activo seleccionado de la línea se sigue ofreciendo aunque figure en usedAssetIds', async () => {
  const api = withSearch([ranger])
  const mounted = mount({ value: 'asset-ranger', usedAssetIds: new Set(['asset-ranger']) })
  mounted.click(mounted.trigger())
  await flush()
  assert.equal(mounted.options().length, 1)
  assert.equal(mounted.options()[0].getAttribute('aria-selected'), 'true')
  assert.deepEqual(api.calls[0], { q: undefined, limit: 20, selectedId: 'asset-ranger' })
  mounted.unmount()
  api.restore()
})
