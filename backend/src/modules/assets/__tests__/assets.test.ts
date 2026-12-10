import request from 'supertest'
import { Prisma } from '@prisma/client'
import { app } from '../../../app'
import { adminToken, userToken, mockDbUser } from '../../../__tests__/helpers/auth'

// ── Prisma mock ───────────────────────────────────────────────────────────────

jest.mock('../../../config/database', () => ({
  prisma: {
    user: { findUnique: jest.fn() },
    asset: {
      findMany:         jest.fn(),
      count:            jest.fn(),
      groupBy:          jest.fn(),
      aggregate:        jest.fn(),
      findUnique:       jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findFirst:        jest.fn(),
      create:           jest.fn(),
      update:           jest.fn(),
      delete:           jest.fn(),
    },
    company: { findMany: jest.fn() },
    costCenter: { findMany: jest.fn() },
    assetAllocation: {
      deleteMany: jest.fn(),
      createMany: jest.fn(),
    },
    assetValueHistory: {
      findMany:  jest.fn(),
      findFirst: jest.fn(),
      create:    jest.fn(),
      update:    jest.fn(),
    },
    assetAttachment: {
      findMany:  jest.fn(),
      findFirst: jest.fn(),
      create:    jest.fn(),
      delete:    jest.fn(),
    },
    assetStatusHistory: {
      findMany: jest.fn(),
      create:   jest.fn(),
    },
    producerTask: { updateMany: jest.fn() },
    $transaction: jest.fn(),
    $queryRaw:    jest.fn(),
  },
}))

jest.mock('../../../config/cloudinary', () => ({
  isCloudinaryConfigured: jest.fn(() => false),
  uploadToCloudinary:     jest.fn(),
  deleteFromCloudinary:   jest.fn(),
}))

import { prisma } from '../../../config/database'
import { deleteFromCloudinary } from '../../../config/cloudinary'
const db = prisma as any

beforeEach(() => {
  db.user.findUnique.mockResolvedValue(mockDbUser())
  // hardDelete() usa la forma en array ($transaction([...])) — alcanza con
  // resolver cada operación en paralelo, igual que hace Prisma de verdad
  // (mismo criterio que policies.test.ts).
  db.$transaction.mockImplementation((arg: unknown) =>
    typeof arg === 'function' ? (arg as (tx: unknown) => unknown)(db) : Promise.all(arg as unknown[]),
  )
})

// ── Fixtures ──────────────────────────────────────────────────────────────────

const BASE_DATE = new Date('2026-01-01T00:00:00.000Z')

// Proper UUIDs required by Zod .uuid() validation on costCenterId
const ASSET_ID   = '30000000-0000-0000-0000-000000000001'
const CC_ID      = '40000000-0000-0000-0000-000000000001'
const CC_ID2     = '40000000-0000-0000-0000-000000000002'
const COMPANY_ID = '50000000-0000-0000-0000-000000000001'
const OTHER_ID   = '30000000-0000-0000-0000-000000000099'

const fakeCostCenter = {
  id: CC_ID,
  name: 'Producción',
  code: 'PROD',
  isActive: true,
}

const fakeCompany = {
  id: COMPANY_ID,
  name: 'Empresa Test',
  cuit: '30-71234567-8',
  isActive: true,
}

const fakeAsset = {
  id: ASSET_ID,
  name: 'Toyota Hilux',
  assetType: 'camioneta',
  brand: 'Toyota',
  model: 'Hilux 4x4',
  serialNumber: null,
  purchaseDate: null,
  purchaseValue: null,
  currentValue: null,
  location: null,
  description: null,
  isActive: true,
  createdAt: BASE_DATE,
  updatedAt: BASE_DATE,
  allocations: [
    {
      id: '30000000-0000-0000-0000-000000000002',
      assetId: ASSET_ID,
      companyId: COMPANY_ID,
      costCenterId: CC_ID,
      percentage: 100,
      company: { id: COMPANY_ID, name: 'Empresa Test', cuit: '30-71234567-8' },
      costCenter: { id: CC_ID, name: 'Producción', code: 'PROD' },
    },
  ],
  valueHistory: [],
  attachments: [],
  _count: { attachments: 0, fireExtinguishers: 0 },
}

const validAssetBody = {
  name: 'Toyota Hilux',
  assetType: 'camioneta',
  currency: 'USD',
  exchangeRate: 1500,
  allocations: [{ companyId: COMPANY_ID, costCenterId: CC_ID, percentage: 100 }],
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('Assets API', () => {

  // ── GET /api/v1/assets ──────────────────────────────────────────────────────

  describe('GET /api/v1/assets', () => {
    it('returns 200 with paginated list', async () => {
      db.asset.findMany.mockResolvedValue([fakeAsset])
      db.asset.count.mockResolvedValue(1)

      const res = await request(app)
        .get('/api/v1/assets')
        .set('Authorization', `Bearer ${adminToken()}`)

      expect(res.status).toBe(200)
      expect(res.body.data).toHaveLength(1)
      expect(res.body.data[0].name).toBe('Toyota Hilux')
      expect(res.body.pagination.total).toBe(1)
    })

    describe('summary (Fase 3B)', () => {
      beforeEach(() => {
        db.asset.findMany.mockResolvedValue([fakeAsset])
        db.asset.count.mockResolvedValue(57)
        db.asset.groupBy.mockResolvedValue([
          { status: 'activo', _count: { _all: 50 } },
          { status: 'baja', _count: { _all: 5 } },
          { status: 'vendido', _count: { _all: 2 } },
        ])
        // Una rama del fallback por aggregate (ver assetsService.summarize).
        db.asset.aggregate.mockImplementation((args: { _sum: Record<string, boolean> }) => {
          if (args._sum.currentValueUsd) return Promise.resolve({ _sum: { currentValueUsd: 1000 } })
          if (args._sum.currentValue) return Promise.resolve({ _sum: { currentValue: 200 } })
          return Promise.resolve({ _sum: { purchaseValue: 30 } })
        })
      })

      it.each(['', '?includeSummary=false'])('keeps the legacy response and runs no summary query (query "%s")', async (qs) => {
        const res = await request(app).get(`/api/v1/assets${qs}`).set('Authorization', `Bearer ${adminToken()}`)
        expect(res.status).toBe(200)
        expect(res.body).not.toHaveProperty('summary')
        expect(Object.keys(res.body).sort()).toEqual(['data', 'pagination'])
        expect(db.asset.groupBy).not.toHaveBeenCalled()
        expect(db.asset.aggregate).not.toHaveBeenCalled()
      })

      it('computes the summary over the whole filtered set, not the requested page', async () => {
        const res = await request(app)
          .get('/api/v1/assets?includeSummary=true&page=3&limit=1&search=hilux&assetType=Rodado')
          .set('Authorization', `Bearer ${adminToken()}`)

        expect(res.status).toBe(200)
        expect(res.body.data).toHaveLength(1)
        expect(res.body.summary).toEqual({
          total: 57,
          byStatus: { activo: 50, baja: 5, vendido: 2 },
          activeValueUsd: 1230,
        })
        const listWhere = db.asset.findMany.mock.calls[0][0].where
        const groupByArgs = db.asset.groupBy.mock.calls[0][0]
        expect(groupByArgs.where).toEqual(listWhere)
        expect(groupByArgs.where.assetType).toBe('Rodado')
        expect(groupByArgs).not.toHaveProperty('skip')
        expect(groupByArgs).not.toHaveProperty('take')
      })

      it('reproduces the frontend currentValueUsd ?? currentValue ?? purchaseValue fallback, only for status activo', async () => {
        await request(app).get('/api/v1/assets?includeSummary=true').set('Authorization', `Bearer ${adminToken()}`)

        const wheres = db.asset.aggregate.mock.calls.map((c: [{ where: { AND: unknown[] } }]) => c[0].where.AND)
        expect(wheres).toHaveLength(3)
        for (const and of wheres) expect(and[0]).toEqual({ AND: [{}, { status: 'activo' }] })
        expect(wheres[0].slice(1)).toEqual([{ currentValueUsd: { not: null } }])
        expect(wheres[1].slice(1)).toEqual([{ currentValueUsd: null }, { currentValue: { not: null } }])
        expect(wheres[2].slice(1)).toEqual([{ currentValueUsd: null }, { currentValue: null }])
      })
    })

    describe('server-side sort (Fase 3A)', () => {
      beforeEach(() => {
        db.asset.findMany.mockResolvedValue([])
        db.asset.count.mockResolvedValue(0)
      })
      const lastOrderBy = () => db.asset.findMany.mock.calls.at(-1)[0].orderBy

      it('keeps the legacy name asc order when no sortBy is sent (plus id tiebreak)', async () => {
        await request(app).get('/api/v1/assets').set('Authorization', `Bearer ${adminToken()}`)
        expect(lastOrderBy()).toEqual([{ name: 'asc' }, { id: 'asc' }])
      })

      it('sorts the whole filtered set in the query, before skip/take', async () => {
        await request(app)
          .get('/api/v1/assets?sortBy=year&sortDir=desc&page=3&limit=20')
          .set('Authorization', `Bearer ${adminToken()}`)
        const call = db.asset.findMany.mock.calls.at(-1)[0]
        expect(call.orderBy).toEqual([{ year: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }])
        expect(call.skip).toBe(40)
      })

      it('maps frontend column ids to real columns and relations', async () => {
        await request(app).get('/api/v1/assets?sortBy=plate').set('Authorization', `Bearer ${adminToken()}`)
        expect(lastOrderBy()[0]).toEqual({ licensePlateNormalized: { sort: 'asc', nulls: 'last' } })

        await request(app).get('/api/v1/assets?sortBy=fixedAssetCode&sortDir=desc').set('Authorization', `Bearer ${adminToken()}`)
        expect(lastOrderBy()[0]).toEqual({ fixedAsset: { name: 'desc' } })

        await request(app).get('/api/v1/assets?sortBy=attachmentsCount').set('Authorization', `Bearer ${adminToken()}`)
        expect(lastOrderBy()[0]).toEqual({ attachments: { _count: 'asc' } })
      })

      it.each(['patrimonialValueUsd', 'companyId', 'chassisNumber', 'id; DROP TABLE'])(
        'rejects sortBy=%s (computed column or not whitelisted)',
        async (sortBy) => {
          const res = await request(app)
            .get(`/api/v1/assets?sortBy=${encodeURIComponent(sortBy)}`)
            .set('Authorization', `Bearer ${adminToken()}`)
          expect(res.status).toBe(422)
        },
      )
    })

    it('returns 401 without token', async () => {
      const res = await request(app).get('/api/v1/assets')
      expect(res.status).toBe(401)
    })

    it('a USER without the assets module gets 403', async () => {
      db.user.findUnique.mockResolvedValueOnce(mockDbUser({ role: 'USER', modules: [] }))
      db.asset.findMany.mockResolvedValue([])
      db.asset.count.mockResolvedValue(0)

      const res = await request(app)
        .get('/api/v1/assets')
        .set('Authorization', `Bearer ${userToken()}`)

      expect(res.status).toBe(403)
    })

    it('a USER with the assets module can list assets', async () => {
      db.user.findUnique.mockResolvedValueOnce(mockDbUser({ role: 'USER', modules: ['assets'] }))
      db.asset.findMany.mockResolvedValue([])
      db.asset.count.mockResolvedValue(0)

      const res = await request(app)
        .get('/api/v1/assets')
        .set('Authorization', `Bearer ${userToken()}`)

      expect(res.status).toBe(200)
    })
  })

  describe('GET /api/v1/assets/search', () => {
    const searchAsset = {
      id: ASSET_ID,
      code: 'ACT-001',
      name: 'Toyota Hilux',
      assetType: 'camioneta',
      status: 'vendido',
      metadata: { plate: 'AB123CD', chassisNumber: 'CH-001', engineNumber: 'MT-001' },
      brand: 'Toyota',
      model: 'Hilux SRV',
      serialNumber: null,
      fixedAssetCode: 'BU-01',
      fixedAsset: { code: 'BU-01', name: 'Rodados' },
    }

    it('returns a lightweight list and applies the associable-status scope', async () => {
      db.asset.findMany.mockResolvedValue([searchAsset])

      const res = await request(app)
        .get('/api/v1/assets/search?q=hilux')
        .set('Authorization', `Bearer ${adminToken()}`)

      expect(res.status).toBe(200)
      expect(res.body.data).toEqual([{
        id: ASSET_ID,
        name: 'Toyota Hilux',
        code: 'ACT-001',
        status: 'vendido',
        assetType: 'camioneta',
        plate: 'AB123CD',
        brand: 'Toyota',
        model: 'Hilux SRV',
        serialNumber: null,
        // Solo claves identificatorias: engineNumber se busca pero no viaja.
        metadata: { plate: 'AB123CD', chassisNumber: 'CH-001' },
        fixedAssetCode: 'BU-01',
        fixedAssetName: 'Rodados',
      }])
      expect(db.asset.findMany.mock.calls[0][0].select).toEqual(expect.objectContaining({
        brand: true, model: true, serialNumber: true,
      }))
      expect(db.asset.findMany).toHaveBeenCalledWith(expect.objectContaining({
        take: 20,
        where: expect.objectContaining({
          AND: expect.arrayContaining([
            { isActive: true, status: { in: ['activo', 'vendido'] } },
          ]),
        }),
      }))
      const searchScope = db.asset.findMany.mock.calls[0][0].where.AND[1].OR
      expect(searchScope).toEqual(expect.arrayContaining([
        { name: { contains: 'hilux', mode: 'insensitive' } },
        { code: { contains: 'hilux', mode: 'insensitive' } },
        { brand: { contains: 'hilux', mode: 'insensitive' } },
        { model: { contains: 'hilux', mode: 'insensitive' } },
        { serialNumber: { contains: 'hilux', mode: 'insensitive' } },
        { metadata: { path: ['plate'], string_contains: 'hilux' } },
        { metadata: { path: ['chassisNumber'], string_contains: 'hilux' } },
        { metadata: { path: ['engineNumber'], string_contains: 'hilux' } },
        { fixedAssetCode: { contains: 'hilux', mode: 'insensitive' } },
        { fixedAsset: { is: { code: { contains: 'hilux', mode: 'insensitive' } } } },
        { fixedAsset: { is: { name: { contains: 'hilux', mode: 'insensitive' } } } },
      ]))
    })

    it('omits non-identifying and blank metadata values from search results', async () => {
      db.asset.findMany.mockResolvedValue([{
        ...searchAsset,
        assetType: 'Establecimiento',
        metadata: { locality: 'Lobos', province: '  ', surfaceHa: 120, buildings: [{ name: 'Galpón' }] },
        brand: null,
        model: null,
      }])

      const res = await request(app)
        .get('/api/v1/assets/search')
        .set('Authorization', `Bearer ${adminToken()}`)

      expect(res.status).toBe(200)
      expect(res.body.data[0].metadata).toEqual({ locality: 'Lobos' })
      expect(res.body.data[0].plate).toBeNull()
    })

    it('rejects limits greater than 50 through query validation', async () => {
      const res = await request(app)
        .get('/api/v1/assets/search?limit=51')
        .set('Authorization', `Bearer ${adminToken()}`)

      expect(res.status).toBe(422)
      expect(db.asset.findMany).not.toHaveBeenCalled()
    })

    it('keeps an associable selected asset even when it is outside the search results', async () => {
      db.asset.findMany.mockResolvedValue([])
      db.asset.findFirst.mockResolvedValue(searchAsset)

      const res = await request(app)
        .get(`/api/v1/assets/search?q=inexistente&selectedId=${ASSET_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)

      expect(res.status).toBe(200)
      expect(res.body.data[0].id).toBe(ASSET_ID)
      expect(db.asset.findFirst).toHaveBeenCalledWith(expect.objectContaining({
        where: { AND: [
          { isActive: true, status: { in: ['activo', 'vendido'] } },
          { id: ASSET_ID },
        ] },
      }))
    })

    it('allows a user with the policies module to search policy assets', async () => {
      db.user.findUnique.mockResolvedValueOnce(mockDbUser({ role: 'USER', modules: ['policies'] }))
      db.asset.findMany.mockResolvedValue([])

      const res = await request(app)
        .get('/api/v1/assets/search')
        .set('Authorization', `Bearer ${userToken()}`)

      expect(res.status).toBe(200)
    })
  })

  // ── GET /api/v1/assets/:id ──────────────────────────────────────────────────

  describe('GET /api/v1/assets/:id', () => {
    it('returns 200 with asset detail', async () => {
      db.asset.findUnique.mockResolvedValue(fakeAsset)

      const res = await request(app)
        .get(`/api/v1/assets/${ASSET_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)

      expect(res.status).toBe(200)
      expect(res.body.data.id).toBe(ASSET_ID)
      expect(res.body.data.allocations).toHaveLength(1)
    })

    it('returns 404 when asset does not exist', async () => {
      db.asset.findUnique.mockResolvedValue(null)

      const res = await request(app)
        .get(`/api/v1/assets/${OTHER_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)

      expect(res.status).toBe(404)
      expect(res.body.error.code).toBe('NOT_FOUND')
    })
  })

  // ── POST /api/v1/assets ─────────────────────────────────────────────────────

  describe('POST /api/v1/assets', () => {
    it('returns 201 when ADMIN creates an asset', async () => {
      db.company.findMany.mockResolvedValue([fakeCompany])
      db.costCenter.findMany.mockResolvedValue([fakeCostCenter])
      db.$queryRaw.mockResolvedValue([{ nextval: 1n }])
      // create uses a callback-based $transaction(async (tx) => { tx.asset.create, tx.assetAllocation.createMany, tx.assetStatusHistory.create })
      db.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          asset: {
            create: jest.fn().mockResolvedValue(fakeAsset),
          },
          assetAllocation: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
          assetStatusHistory: { create: jest.fn().mockResolvedValue({}) },
        }),
      )
      db.asset.findUniqueOrThrow.mockResolvedValue(fakeAsset)

      const res = await request(app)
        .post('/api/v1/assets')
        .set('Authorization', `Bearer ${adminToken()}`)
        .send(validAssetBody)

      expect(res.status).toBe(201)
      expect(res.body.data.name).toBe('Toyota Hilux')
    })

    it('passes fireExtinguisherAuditable/insuranceAuditable through to asset.create, defaulting to false when omitted', async () => {
      db.company.findMany.mockResolvedValue([fakeCompany])
      db.costCenter.findMany.mockResolvedValue([fakeCostCenter])
      db.$queryRaw.mockResolvedValue([{ nextval: 1n }])
      const createMock = jest.fn().mockResolvedValue(fakeAsset)
      db.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          asset: { create: createMock },
          assetAllocation: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
          assetStatusHistory: { create: jest.fn().mockResolvedValue({}) },
        }),
      )
      db.asset.findUniqueOrThrow.mockResolvedValue(fakeAsset)

      await request(app)
        .post('/api/v1/assets')
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ ...validAssetBody, fireExtinguisherAuditable: true, insuranceAuditable: true })

      expect(createMock.mock.calls[0][0].data.fireExtinguisherAuditable).toBe(true)
      expect(createMock.mock.calls[0][0].data.insuranceAuditable).toBe(true)

      createMock.mockClear()
      await request(app)
        .post('/api/v1/assets')
        .set('Authorization', `Bearer ${adminToken()}`)
        .send(validAssetBody)

      expect(createMock.mock.calls[0][0].data.fireExtinguisherAuditable).toBe(false)
      expect(createMock.mock.calls[0][0].data.insuranceAuditable).toBe(false)
    })

    it('returns 201 when CONTADOR creates an asset', async () => {
      db.company.findMany.mockResolvedValue([fakeCompany])
      db.costCenter.findMany.mockResolvedValue([fakeCostCenter])
      db.$queryRaw.mockResolvedValue([{ nextval: 1n }])
      db.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          asset: {
            create: jest.fn().mockResolvedValue(fakeAsset),
          },
          assetAllocation: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
          assetStatusHistory: { create: jest.fn().mockResolvedValue({}) },
        }),
      )
      db.asset.findUniqueOrThrow.mockResolvedValue(fakeAsset)
      db.user.findUnique.mockResolvedValueOnce(mockDbUser({ role: 'USER', modules: ['assets'] }))

      const res = await request(app)
        .post('/api/v1/assets')
        .set('Authorization', `Bearer ${userToken()}`)
        .send(validAssetBody)

      expect(res.status).toBe(201)
    })

    it('returns 403 when a USER without the assets module tries to create asset', async () => {
      db.user.findUnique.mockResolvedValueOnce(mockDbUser({ role: 'USER', modules: [] }))

      const res = await request(app)
        .post('/api/v1/assets')
        .set('Authorization', `Bearer ${userToken()}`)
        .send(validAssetBody)

      expect(res.status).toBe(403)
    })

    it('returns 422 when name is missing', async () => {
      const res = await request(app)
        .post('/api/v1/assets')
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ assetType: 'camioneta', allocations: [{ costCenterId: 'cc-uuid-1', percentage: 100 }] })

      expect(res.status).toBe(422)
      expect(res.body.error.code).toBe('VALIDATION_ERROR')
    })

    it('returns 422 when allocations do not sum to 100%', async () => {
      const res = await request(app)
        .post('/api/v1/assets')
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({
          name: 'Toyota Hilux',
          assetType: 'camioneta',
          allocations: [
            { companyId: COMPANY_ID, costCenterId: CC_ID, percentage: 60 },
            { companyId: COMPANY_ID, costCenterId: CC_ID2, percentage: 30 },
            // 90% total — should fail
          ],
        })

      expect(res.status).toBe(422)
      expect(res.body.error.details.some((d: { message: string }) =>
        d.message.includes('100%'),
      )).toBe(true)
    })

    it('returns 422 when allocations array is empty', async () => {
      const res = await request(app)
        .post('/api/v1/assets')
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ name: 'Toyota Hilux', assetType: 'camioneta', allocations: [] })

      expect(res.status).toBe(422)
    })

    it('returns 400 when cost center does not exist', async () => {
      db.company.findMany.mockResolvedValue([fakeCompany])
      db.costCenter.findMany.mockResolvedValue([]) // cost center not found

      const res = await request(app)
        .post('/api/v1/assets')
        .set('Authorization', `Bearer ${adminToken()}`)
        .send(validAssetBody)

      expect(res.status).toBe(400)
      expect(res.body.error.code).toBe('INVALID_REFERENCE')
    })

    it('returns 409 when creating asset with duplicate license plate (same format)', async () => {
      db.company.findMany.mockResolvedValue([fakeCompany])
      db.costCenter.findMany.mockResolvedValue([fakeCostCenter])
      db.$queryRaw.mockResolvedValue([{ nextval: 1n }])
      // asset.findFirst returns existing asset with same normalized plate
      db.asset.findFirst.mockResolvedValue({ id: OTHER_ID, name: 'Otra Hilux', code: 'ACT-00002' })

      const res = await request(app)
        .post('/api/v1/assets')
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({
          ...validAssetBody,
          metadata: { plate: 'AB 123 CD' },
        })

      expect(res.status).toBe(409)
      expect(res.body.error.code).toBe('DUPLICATE_LICENSE_PLATE')
    })

    it('returns 409 when creating asset with duplicate license plate (different format)', async () => {
      db.company.findMany.mockResolvedValue([fakeCompany])
      db.costCenter.findMany.mockResolvedValue([fakeCostCenter])
      db.$queryRaw.mockResolvedValue([{ nextval: 1n }])
      // Existing asset has "AB123CD", new one has "AB 123 CD" — both normalize to "AB123CD"
      db.asset.findFirst.mockResolvedValue({ id: OTHER_ID, name: 'Otra Hilux', code: 'ACT-00002' })

      const res = await request(app)
        .post('/api/v1/assets')
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({
          ...validAssetBody,
          metadata: { plate: 'AB 123 CD' },
        })

      expect(res.status).toBe(409)
      expect(res.body.error.code).toBe('DUPLICATE_LICENSE_PLATE')
    })

    it('returns 201 when creating asset without license plate', async () => {
      db.company.findMany.mockResolvedValue([fakeCompany])
      db.costCenter.findMany.mockResolvedValue([fakeCostCenter])
      db.$queryRaw.mockResolvedValue([{ nextval: 1n }])
      db.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          asset: { create: jest.fn().mockResolvedValue(fakeAsset) },
          assetAllocation: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
          assetStatusHistory: { create: jest.fn().mockResolvedValue({}) },
        }),
      )
      db.asset.findUniqueOrThrow.mockResolvedValue(fakeAsset)

      const res = await request(app)
        .post('/api/v1/assets')
        .set('Authorization', `Bearer ${adminToken()}`)
        .send(validAssetBody) // no metadata.plate

      expect(res.status).toBe(201)
    })

    it('returns 201 when creating asset with empty license plate', async () => {
      db.company.findMany.mockResolvedValue([fakeCompany])
      db.costCenter.findMany.mockResolvedValue([fakeCostCenter])
      db.$queryRaw.mockResolvedValue([{ nextval: 1n }])
      db.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          asset: { create: jest.fn().mockResolvedValue(fakeAsset) },
          assetAllocation: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
          assetStatusHistory: { create: jest.fn().mockResolvedValue({}) },
        }),
      )
      db.asset.findUniqueOrThrow.mockResolvedValue(fakeAsset)

      const res = await request(app)
        .post('/api/v1/assets')
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({
          ...validAssetBody,
          metadata: { plate: '' },
        })

      expect(res.status).toBe(201)
    })
  })

  // ── PUT /api/v1/assets/:id ──────────────────────────────────────────────────

  describe('PUT /api/v1/assets/:id', () => {
    // update() ahora corre todo en una única transacción interactiva
    // ($transaction(async (tx) => {...})) — se mockea pasándole un tx de
    // prueba con los mismos jest.fn() que se quieran inspeccionar.
    function mockUpdateTransaction(tx: Record<string, unknown> = {}) {
      db.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          asset: { update: jest.fn().mockResolvedValue({ id: ASSET_ID }) },
          assetStatusHistory: { create: jest.fn().mockResolvedValue({}) },
          assetValueHistory: {
            findFirst: jest.fn().mockResolvedValue(null),
            // findMany resuelve "¿esta fecha es la más reciente del historial?"
            // (syncAssetCurrentValueIfLatest) — vacío por default = nunca lo es,
            // así los tests que no la mockean explícitamente no tocan asset.update.
            findMany: jest.fn().mockResolvedValue([]),
            create: jest.fn().mockResolvedValue({}),
            update: jest.fn().mockResolvedValue({}),
          },
          ...tx,
        }),
      )
    }

    it('returns 200 when ADMIN updates asset fields', async () => {
      db.asset.findUnique.mockResolvedValue(fakeAsset)
      mockUpdateTransaction()

      const res = await request(app)
        .put(`/api/v1/assets/${ASSET_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ name: 'Toyota Hilux Pro' })

      expect(res.status).toBe(200)
    })

    it('returns 404 when asset does not exist', async () => {
      db.asset.findUnique.mockResolvedValue(null)

      const res = await request(app)
        .put(`/api/v1/assets/${OTHER_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ name: 'Updated' })

      expect(res.status).toBe(404)
    })

    it('returns 403 when a USER without the assets module tries to update', async () => {
      db.user.findUnique.mockResolvedValueOnce(mockDbUser({ role: 'USER', modules: [] }))

      const res = await request(app)
        .put(`/api/v1/assets/${ASSET_ID}`)
        .set('Authorization', `Bearer ${userToken()}`)
        .send({ name: 'Updated' })

      expect(res.status).toBe(403)
    })

    it('does not touch value history when neither currentValue nor patrimonialValueNew are in the payload', async () => {
      db.asset.findUnique.mockResolvedValue(fakeAsset)
      const findFirst = jest.fn()
      mockUpdateTransaction({ assetValueHistory: { findFirst, create: jest.fn(), update: jest.fn() } })

      const res = await request(app)
        .put(`/api/v1/assets/${ASSET_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ name: 'Toyota Hilux Pro' })

      expect(res.status).toBe(200)
      expect(findFirst).not.toHaveBeenCalled()
    })

    it('creates a new value-history entry when currentValue is saved on a valuation date with no existing entry, and syncs it as the asset current value since it is the latest', async () => {
      const valuationDate = new Date('2026-07-29T00:00:00.000Z')
      db.asset.findUnique.mockResolvedValue({ ...fakeAsset, purchaseDate: new Date('2026-01-01T00:00:00.000Z') })
      const findFirst = jest.fn().mockResolvedValue(null)
      const historyCreate = jest.fn().mockResolvedValue({ id: 'vh-new-1', date: valuationDate })
      const findMany = jest.fn().mockResolvedValue([{ id: 'vh-new-1', date: valuationDate }])
      const assetUpdate = jest.fn().mockResolvedValue({ id: ASSET_ID })
      mockUpdateTransaction({
        asset: { update: assetUpdate },
        assetValueHistory: { findFirst, findMany, create: historyCreate, update: jest.fn() },
      })

      const res = await request(app)
        .put(`/api/v1/assets/${ASSET_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ currentValue: 45000, currency: 'USD', exchangeRate: 1500, purchaseDate: '2026-07-29' })

      expect(res.status).toBe(200)
      expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ assetId: ASSET_ID, type: 'real' }),
      }))
      expect(historyCreate).toHaveBeenCalledTimes(1)
      const data = historyCreate.mock.calls[0][0].data
      expect(data.value).toBe(45000)
      expect(data.valueUsd).toBe(45000)
      expect(data.valueArs).toBe(67500000)
      expect(data.type).toBe('real')

      // Es la entrada más reciente del historial → se refleja como valor actual del activo.
      expect(assetUpdate).toHaveBeenCalledWith({
        where: { id: ASSET_ID },
        data: { currentValue: 45000, currentValueArs: 67500000, currentValueUsd: 45000 },
      })
    })

    it('updates the existing value-history entry instead of creating a new one when the valuation date is unchanged', async () => {
      const sameDate = new Date('2026-07-29T00:00:00.000Z')
      db.asset.findUnique.mockResolvedValue({ ...fakeAsset, purchaseDate: sameDate })
      const findFirst = jest.fn().mockResolvedValue({ id: 'vh-existing-1' })
      const historyUpdate = jest.fn().mockResolvedValue({ id: 'vh-existing-1', date: sameDate })
      const historyCreate = jest.fn()
      const findMany = jest.fn().mockResolvedValue([{ id: 'vh-existing-1', date: sameDate }])
      mockUpdateTransaction({ assetValueHistory: { findFirst, findMany, create: historyCreate, update: historyUpdate } })

      const res = await request(app)
        .put(`/api/v1/assets/${ASSET_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ currentValue: 46000, currency: 'USD', exchangeRate: 1500, purchaseDate: '2026-07-29' })

      expect(res.status).toBe(200)
      expect(historyCreate).not.toHaveBeenCalled()
      expect(historyUpdate).toHaveBeenCalledWith({
        where: { id: 'vh-existing-1' },
        data: expect.objectContaining({ value: 46000, valueUsd: 46000, valueArs: 69000000 }),
      })
    })

    it('does not overwrite the asset current value when the saved valuation date is not the most recent in the history', async () => {
      const oldDate = new Date('2026-01-15T00:00:00.000Z')
      const newerDate = new Date('2026-07-20T00:00:00.000Z')
      db.asset.findUnique.mockResolvedValue({ ...fakeAsset, purchaseDate: oldDate })
      const findFirst = jest.fn().mockResolvedValue(null)
      const historyCreate = jest.fn().mockResolvedValue({ id: 'vh-old-1', date: oldDate })
      // Ya existe una entrada más nueva (cargada desde el "+" de Valuaciones) — no debe pisarse.
      const findMany = jest.fn().mockResolvedValue([{ id: 'vh-newer-1', date: newerDate }])
      const assetUpdate = jest.fn().mockResolvedValue({ id: ASSET_ID })
      mockUpdateTransaction({
        asset: { update: assetUpdate },
        assetValueHistory: { findFirst, findMany, create: historyCreate, update: jest.fn() },
      })

      const res = await request(app)
        .put(`/api/v1/assets/${ASSET_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ currentValue: 40000, currency: 'USD', exchangeRate: 1500, purchaseDate: '2026-01-15' })

      expect(res.status).toBe(200)
      expect(historyCreate).toHaveBeenCalledTimes(1)
      // El historial sí registra la carga (fecha vieja) y el update general de
      // campos sí corre, pero ninguno de los dos toca currentValue/currentValueArs/Usd —
      // esos solo se pisan cuando la fecha guardada es la más reciente.
      for (const call of assetUpdate.mock.calls) {
        expect(call[0].data).not.toHaveProperty('currentValue')
        expect(call[0].data).not.toHaveProperty('currentValueArs')
        expect(call[0].data).not.toHaveProperty('currentValueUsd')
      }
    })

    it('syncs the patrimonialValueNew entry independently under type "nuevo"', async () => {
      const valuationDate = new Date('2026-07-29T00:00:00.000Z')
      db.asset.findUnique.mockResolvedValue({ ...fakeAsset, purchaseDate: valuationDate })
      const findFirst = jest.fn().mockResolvedValue(null)
      const historyCreate = jest.fn().mockResolvedValue({ id: 'vh-new-2', date: valuationDate })
      const findMany = jest.fn().mockResolvedValue([{ id: 'vh-new-2', date: valuationDate }])
      mockUpdateTransaction({ assetValueHistory: { findFirst, findMany, create: historyCreate, update: jest.fn() } })

      const res = await request(app)
        .put(`/api/v1/assets/${ASSET_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ patrimonialValueNew: 52000, currency: 'USD', exchangeRate: 1500, purchaseDate: '2026-07-29' })

      expect(res.status).toBe(200)
      expect(historyCreate).toHaveBeenCalledTimes(1)
      const data = historyCreate.mock.calls[0][0].data
      expect(data.type).toBe('nuevo')
      expect(data.value).toBe(52000)
    })

    it('returns 200 when updating asset while keeping the same license plate', async () => {
      db.asset.findUnique.mockResolvedValue(fakeAsset)
      // No conflict — asset finds itself (excluded by id)
      db.asset.findFirst.mockResolvedValue(null)
      mockUpdateTransaction()

      const res = await request(app)
        .put(`/api/v1/assets/${ASSET_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ metadata: { plate: 'AB 123 CD' } })

      expect(res.status).toBe(200)
    })

    it('returns 200 when changing plate format on same asset (AB123CD → AB 123 CD)', async () => {
      // Asset already has plate "AB123CD" — editing to "AB 123 CD" (same normalized)
      const assetWithPlate = { ...fakeAsset, metadata: { plate: 'AB123CD' } }
      db.asset.findUnique.mockResolvedValue(assetWithPlate)
      // findFirst excludes current asset by id → no conflict
      db.asset.findFirst.mockResolvedValue(null)
      mockUpdateTransaction()

      const res = await request(app)
        .put(`/api/v1/assets/${ASSET_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ metadata: { plate: 'AB 123 CD' } })

      expect(res.status).toBe(200)
    })

    it('returns 409 when updating asset to a license plate belonging to another asset', async () => {
      db.asset.findUnique.mockResolvedValue(fakeAsset)
      // Conflict — another asset has this plate
      db.asset.findFirst.mockResolvedValue({ id: OTHER_ID, name: 'Otra Hilux', code: 'ACT-00002' })

      const res = await request(app)
        .put(`/api/v1/assets/${ASSET_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ metadata: { plate: 'AB 123 CD' } })

      expect(res.status).toBe(409)
      expect(res.body.error.code).toBe('DUPLICATE_LICENSE_PLATE')
    })

    it('returns 409 when updating to plate with different format but same normalized value', async () => {
      db.asset.findUnique.mockResolvedValue(fakeAsset)
      // Existing plate "AB123CD" normalizes to same as "AB 123 CD"
      db.asset.findFirst.mockResolvedValue({ id: OTHER_ID, name: 'Otra Hilux', code: 'ACT-00002' })

      const res = await request(app)
        .put(`/api/v1/assets/${ASSET_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ metadata: { plate: 'AB 123 CD' } })

      expect(res.status).toBe(409)
      expect(res.body.error.code).toBe('DUPLICATE_LICENSE_PLATE')
    })
  })

  // ── DELETE /api/v1/assets/:id ───────────────────────────────────────────────

  describe('DELETE /api/v1/assets/:id', () => {
    it('permanently deletes the asset and cleans up its Cloudinary attachments (own + cascaded from insurance audits)', async () => {
      db.asset.findUnique.mockResolvedValue({
        id: ASSET_ID,
        attachments: [{ cloudinaryPublicId: 'asset-file-1' }],
        insuranceAudits: [{ attachments: [{ cloudinaryPublicId: 'audit-file-1' }, { cloudinaryPublicId: null }] }],
      })
      db.asset.delete.mockResolvedValue({ id: ASSET_ID })
      ;(deleteFromCloudinary as jest.Mock).mockResolvedValue(undefined)

      const res = await request(app)
        .delete(`/api/v1/assets/${ASSET_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)

      expect(res.status).toBe(200)
      expect(deleteFromCloudinary).toHaveBeenCalledWith('asset-file-1')
      expect(deleteFromCloudinary).toHaveBeenCalledWith('audit-file-1')
      expect(deleteFromCloudinary).toHaveBeenCalledTimes(2)
      expect(db.asset.delete).toHaveBeenCalledWith({ where: { id: ASSET_ID } })
    })

    it('works when the asset has no attachments at all', async () => {
      db.asset.findUnique.mockResolvedValue({ id: ASSET_ID, attachments: [], insuranceAudits: [] })
      db.asset.delete.mockResolvedValue({ id: ASSET_ID })

      const res = await request(app)
        .delete(`/api/v1/assets/${ASSET_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)

      expect(res.status).toBe(200)
      expect(deleteFromCloudinary).not.toHaveBeenCalled()
      expect(db.asset.delete).toHaveBeenCalledWith({ where: { id: ASSET_ID } })
    })

    // Preservación del histórico de proyecciones: el cascade de
    // AssetRenewalProjectionOverride borraría importes ARS / % anteriores y
    // la trazabilidad de conversión — el borrado físico se rechaza antes.
    it('returns 409 ASSET_HAS_RENEWAL_PROJECTION_HISTORY and never deletes when the asset has projection overrides', async () => {
      db.asset.findUnique.mockResolvedValue({
        id: ASSET_ID,
        _count: { pledges: 0, renewalProjectionOverrides: 2 },
        attachments: [{ cloudinaryPublicId: 'asset-file-1' }],
        insuranceAudits: [],
      })

      const res = await request(app)
        .delete(`/api/v1/assets/${ASSET_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)

      expect(res.status).toBe(409)
      expect(res.body.error.code).toBe('ASSET_HAS_RENEWAL_PROJECTION_HISTORY')
      expect(db.asset.delete).not.toHaveBeenCalled()
      expect(db.$transaction).not.toHaveBeenCalled()
      // Se rechaza ANTES de tocar Cloudinary — no quedan adjuntos huérfanos.
      expect(deleteFromCloudinary).not.toHaveBeenCalled()
    })

    it('counts renewal projection overrides in the pre-delete check and deletes normally when there are none', async () => {
      db.asset.findUnique.mockResolvedValue({
        id: ASSET_ID,
        _count: { pledges: 0, renewalProjectionOverrides: 0 },
        attachments: [],
        insuranceAudits: [],
      })
      db.asset.delete.mockResolvedValue({ id: ASSET_ID })

      const res = await request(app)
        .delete(`/api/v1/assets/${ASSET_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)

      expect(res.status).toBe(200)
      expect(db.asset.findUnique.mock.calls[0][0].select._count).toEqual({ select: { pledges: true, renewalProjectionOverrides: true } })
      expect(db.asset.delete).toHaveBeenCalledWith({ where: { id: ASSET_ID } })
    })

    it('returns 403 when a USER without the assets module tries to delete', async () => {
      db.user.findUnique.mockResolvedValueOnce(mockDbUser({ role: 'USER', modules: [] }))

      const res = await request(app)
        .delete(`/api/v1/assets/${ASSET_ID}`)
        .set('Authorization', `Bearer ${userToken()}`)

      expect(res.status).toBe(403)
    })

    it('returns 404 when asset does not exist', async () => {
      db.asset.findUnique.mockResolvedValue(null)

      const res = await request(app)
        .delete(`/api/v1/assets/${OTHER_ID}`)
        .set('Authorization', `Bearer ${adminToken()}`)

      expect(res.status).toBe(404)
      expect(db.asset.delete).not.toHaveBeenCalled()
    })
  })

  // ── POST /api/v1/assets/:id/de-baja ───────────────────────────────────────────

  describe('POST /api/v1/assets/:id/de-baja', () => {
    it('returns 200 when ADMIN gives the asset de baja', async () => {
      // softDelete() no consulta findUnique — llama directo a
      // $transaction([asset.update(...), assetStatusHistory.create(...)]).
      db.asset.update.mockResolvedValue({ ...fakeAsset, isActive: false })
      db.assetStatusHistory.create.mockResolvedValue({})
      db.$transaction.mockImplementation((arr: unknown[]) => Promise.all(arr))

      const res = await request(app)
        .post(`/api/v1/assets/${ASSET_ID}/de-baja`)
        .set('Authorization', `Bearer ${adminToken()}`)

      expect(res.status).toBe(200)
      expect(db.asset.update.mock.calls[0][0].data.isActive).toBe(false)
    })

    it('returns 403 when a USER without the assets module tries to give it de baja', async () => {
      db.user.findUnique.mockResolvedValueOnce(mockDbUser({ role: 'USER', modules: [] }))

      const res = await request(app)
        .post(`/api/v1/assets/${ASSET_ID}/de-baja`)
        .set('Authorization', `Bearer ${userToken()}`)

      expect(res.status).toBe(403)
    })

    it('returns 404 when asset does not exist', async () => {
      // softDelete() detecta "no existe" vía el P2025 que Prisma tira en
      // update() sobre un id inexistente, capturado por handleUpdateNotFound.
      db.asset.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Record not found', {
          code: 'P2025',
          clientVersion: '5.22.0',
        }),
      )
      db.$transaction.mockImplementation((arr: unknown[]) => Promise.all(arr))

      const res = await request(app)
        .post(`/api/v1/assets/${OTHER_ID}/de-baja`)
        .set('Authorization', `Bearer ${adminToken()}`)

      expect(res.status).toBe(404)
    })
  })

  // ── PUT /api/v1/assets/:id/allocations ─────────────────────────────────────

  describe('PUT /api/v1/assets/:id/allocations', () => {
    it('returns 422 when new allocations do not sum to 100%', async () => {
      const res = await request(app)
        .put(`/api/v1/assets/${ASSET_ID}/allocations`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({
          allocations: [
            { companyId: COMPANY_ID, costCenterId: CC_ID, percentage: 50 },
            // missing 50% to reach 100
          ],
        })

      expect(res.status).toBe(422)
    })

    it('returns 200 when ADMIN replaces allocations correctly', async () => {
      // replaceAllocations calls assertExists (findUnique) then findById (findUnique) at the end
      db.asset.findUnique.mockResolvedValueOnce(fakeAsset) // assertAssetExists
      db.company.findMany.mockResolvedValue([fakeCompany])
      db.costCenter.findMany.mockResolvedValue([fakeCostCenter])
      // $transaction receives array of Prisma lazy promises — just resolve it
      db.$transaction.mockResolvedValue([])

      const res = await request(app)
        .put(`/api/v1/assets/${ASSET_ID}/allocations`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ allocations: [{ companyId: COMPANY_ID, costCenterId: CC_ID, percentage: 100 }] })

      expect(res.status).toBe(200)
    })
  })

  // ── POST /api/v1/assets/:id/value-history ───────────────────────────────────

  describe('POST /api/v1/assets/:id/value-history', () => {
    // addValueHistory ahora corre en $transaction (mismo criterio de upsert-por-
    // fecha y sync del valor actual del activo que update()) — se mockea con el
    // mismo patrón que mockUpdateTransaction.
    function mockValueHistoryTransaction(tx: Record<string, unknown> = {}) {
      db.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          asset: { update: jest.fn().mockResolvedValue({ id: ASSET_ID }) },
          assetValueHistory: {
            findFirst: jest.fn().mockResolvedValue(null),
            findMany: jest.fn().mockResolvedValue([]),
            create: jest.fn().mockResolvedValue({}),
            update: jest.fn().mockResolvedValue({}),
          },
          ...tx,
        }),
      )
    }

    it('closes valueArs/valueUsd from value + exchangeRate (value is always USD)', async () => {
      db.asset.findUnique.mockResolvedValue(fakeAsset) // currency lookup
      const historyCreate = jest.fn().mockResolvedValue({ id: 'vh-1', date: new Date('2026-07-14T00:00:00.000Z') })
      mockValueHistoryTransaction({ assetValueHistory: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]), create: historyCreate, update: jest.fn() } })

      const res = await request(app)
        .post(`/api/v1/assets/${ASSET_ID}/value-history`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ value: 1000, exchangeRate: 1200, date: '2026-07-14', type: 'real' })

      expect(res.status).toBe(201)
      const createCall = historyCreate.mock.calls[0][0]
      expect(createCall.data.value).toBe(1000)
      expect(createCall.data.valueUsd).toBe(1000)
      expect(createCall.data.valueArs).toBe(1200000)
      // exchangeRate es solo para calcular — nunca se persiste como columna propia.
      expect(createCall.data.exchangeRate).toBeUndefined()
    })

    it('closes valueArs/valueUsd correctly when the entry is loaded in ARS instead of USD', async () => {
      db.asset.findUnique.mockResolvedValue(fakeAsset)
      const historyCreate = jest.fn().mockResolvedValue({ id: 'vh-ars-1', date: new Date('2026-07-14T00:00:00.000Z') })
      mockValueHistoryTransaction({ assetValueHistory: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]), create: historyCreate, update: jest.fn() } })

      const res = await request(app)
        .post(`/api/v1/assets/${ASSET_ID}/value-history`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ value: 120000, currency: 'ARS', exchangeRate: 1200, date: '2026-07-14', type: 'real' })

      expect(res.status).toBe(201)
      const createCall = historyCreate.mock.calls[0][0]
      // El valor cargado (120000) queda tal cual en la moneda elegida (ARS) —
      // nunca se lo trata como si ya fuera USD.
      expect(createCall.data.value).toBe(120000)
      expect(createCall.data.valueArs).toBe(120000)
      expect(createCall.data.valueUsd).toBe(100)
    })

    it('updates the existing entry in place instead of duplicating it when an entry already exists for that date', async () => {
      db.asset.findUnique.mockResolvedValue(fakeAsset)
      const findFirst = jest.fn().mockResolvedValue({ id: 'vh-existing-9' })
      const historyCreate = jest.fn()
      const historyUpdate = jest.fn().mockResolvedValue({ id: 'vh-existing-9', date: new Date('2026-07-14T00:00:00.000Z') })
      mockValueHistoryTransaction({ assetValueHistory: { findFirst, findMany: jest.fn().mockResolvedValue([]), create: historyCreate, update: historyUpdate } })

      const res = await request(app)
        .post(`/api/v1/assets/${ASSET_ID}/value-history`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ value: 1000, exchangeRate: 1200, date: '2026-07-14', type: 'real' })

      expect(res.status).toBe(201)
      expect(historyCreate).not.toHaveBeenCalled()
      expect(historyUpdate).toHaveBeenCalledWith({
        where: { id: 'vh-existing-9' },
        data: expect.objectContaining({ value: 1000, valueUsd: 1000, valueArs: 1200000 }),
      })
    })

    it('syncs the asset current value when the added entry is the most recent for that type', async () => {
      const date = new Date('2026-07-14T00:00:00.000Z')
      db.asset.findUnique.mockResolvedValue(fakeAsset)
      const historyCreate = jest.fn().mockResolvedValue({ id: 'vh-1', date })
      const assetUpdate = jest.fn().mockResolvedValue({ id: ASSET_ID })
      mockValueHistoryTransaction({
        asset: { update: assetUpdate },
        assetValueHistory: {
          findFirst: jest.fn().mockResolvedValue(null),
          findMany: jest.fn().mockResolvedValue([{ id: 'vh-1', date }]),
          create: historyCreate,
          update: jest.fn(),
        },
      })

      const res = await request(app)
        .post(`/api/v1/assets/${ASSET_ID}/value-history`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ value: 1000, exchangeRate: 1200, date: '2026-07-14', type: 'real' })

      expect(res.status).toBe(201)
      expect(assetUpdate).toHaveBeenCalledWith({
        where: { id: ASSET_ID },
        data: { currentValue: 1000, currentValueArs: 1200000, currentValueUsd: 1000 },
      })
    })

    it('does not touch the asset current value when a newer entry already exists for that type', async () => {
      const date = new Date('2026-01-01T00:00:00.000Z')
      const newerDate = new Date('2026-07-14T00:00:00.000Z')
      db.asset.findUnique.mockResolvedValue(fakeAsset)
      const assetUpdate = jest.fn()
      mockValueHistoryTransaction({
        asset: { update: assetUpdate },
        assetValueHistory: {
          findFirst: jest.fn().mockResolvedValue(null),
          findMany: jest.fn().mockResolvedValue([{ id: 'vh-newer', date: newerDate }]),
          create: jest.fn().mockResolvedValue({ id: 'vh-1', date }),
          update: jest.fn(),
        },
      })

      const res = await request(app)
        .post(`/api/v1/assets/${ASSET_ID}/value-history`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ value: 800, exchangeRate: 1200, date: '2026-01-01', type: 'real' })

      expect(res.status).toBe(201)
      expect(assetUpdate).not.toHaveBeenCalled()
    })

    it('rejects a new value-history entry without exchangeRate', async () => {
      const res = await request(app)
        .post(`/api/v1/assets/${ASSET_ID}/value-history`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ value: 1000, date: '2026-07-14', type: 'real' })

      expect(res.status).toBe(422)
      expect(db.assetValueHistory.create).not.toHaveBeenCalled()
    })

    it('rejects a negative or zero exchangeRate', async () => {
      const res = await request(app)
        .post(`/api/v1/assets/${ASSET_ID}/value-history`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ value: 1000, exchangeRate: 0, date: '2026-07-14', type: 'real' })

      expect(res.status).toBe(422)
      expect(db.assetValueHistory.create).not.toHaveBeenCalled()
    })

    it('returns 404 when the asset does not exist', async () => {
      db.asset.findUnique.mockResolvedValue(null)

      const res = await request(app)
        .post(`/api/v1/assets/${OTHER_ID}/value-history`)
        .set('Authorization', `Bearer ${adminToken()}`)
        .send({ value: 1000, exchangeRate: 1200, date: '2026-07-14', type: 'real' })

      expect(res.status).toBe(404)
    })
  })
})
