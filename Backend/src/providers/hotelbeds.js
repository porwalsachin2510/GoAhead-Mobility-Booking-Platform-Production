import crypto from 'node:crypto'

// Hotelbeds APItude Booking API. Test base: https://api.test.hotelbeds.com
// Auth: Api-key header + X-Signature = sha256(apiKey + secret + unixSeconds).
async function http(creds, path, { method = 'GET', body, signal } = {}) {
  const ts = Math.floor(Date.now() / 1000)
  const signature = crypto.createHash('sha256').update(creds.apiKey + creds.apiSecret + ts).digest('hex')
  const res = await fetch(`${creds.baseUrl}${path}`, {
    method,
    signal,
    headers: { 'Api-key': creds.apiKey, 'X-Signature': signature, Accept: 'application/json', 'Content-Type': 'application/json', 'Accept-Encoding': 'gzip' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Hotelbeds HTTP ${res.status}`)
    err.httpStatus = res.status
    throw err
  }
  return { data, status: res.status }
}

export const hotelbeds = {
  configured: (c) => Boolean(c.apiKey && c.apiSecret && c.baseUrl),
  supports_flight: false,
  supports_hotel: true,
  supports_ground: false,

  async health({ creds, signal }) {
    const { status } = await http(creds, '/hotel-api/1.0/status', { signal })
    return { ok: true, meta: { endpoint: '/hotel-api/1.0/status', status } }
  },

  async search({ creds, payload, signal }) {
    const paxes = Array.from({ length: Number(payload.children || 0) }, (_, i) => ({ type: 'CH', age: Number(payload.childAges?.[i] || 8) }))
    const body = {
      stay: { checkIn: payload.checkIn, checkOut: payload.checkOut },
      occupancies: [{ rooms: Number(payload.rooms || 1), adults: Number(payload.adults || 1), children: Number(payload.children || 0), paxes }],
      destination: { code: payload.destinationCode || payload.cityCode },
    }
    const res = await http(creds, '/hotel-api/1.0/hotels', { method: 'POST', body, signal })
    const offers = (res.data.hotels?.hotels || []).slice(0, 30).flatMap((h) =>
      (h.rooms || []).slice(0, 3).flatMap((room) =>
        (room.rates || []).slice(0, 1).map((rate) => ({
          providerOfferId: rate.rateKey, rateType: rate.rateType, hotelId: String(h.code), hotelName: h.name, stars: Number.parseInt(h.categoryName, 10) || null,
          cityCode: h.destinationCode, zone: h.zoneName, latitude: Number(h.latitude), longitude: Number(h.longitude), roomType: room.name, boardType: rate.boardName,
          refundable: Boolean(rate.cancellationPolicies?.length), cancelDeadline: rate.cancellationPolicies?.[0]?.from,
          supplierAmount: Number(rate.net), supplierCurrency: res.data.hotels.currency || h.currency, raw: { rateKey: rate.rateKey, rateType: rate.rateType },
        })),
      ),
    )
    return { offers, meta: { endpoint: '/hotel-api/1.0/hotels', method: 'POST', status: res.status, summary: { count: offers.length } } }
  },

  async price_recheck({ creds, payload, signal }) {
    if (payload.raw?.rateType === 'BOOKABLE') return { available: true, supplierAmount: payload.supplierAmount, supplierCurrency: payload.supplierCurrency, meta: { endpoint: 'n/a (BOOKABLE rate)', status: 200 } }
    const res = await http(creds, '/hotel-api/1.0/checkrates', { method: 'POST', body: { rooms: [{ rateKey: payload.providerOfferId }] }, signal })
    const rate = res.data.hotel?.rooms?.[0]?.rates?.[0]
    return { available: Boolean(rate), supplierAmount: Number(rate?.net), supplierCurrency: res.data.hotel?.currency, raw: { rateKey: rate?.rateKey || payload.providerOfferId }, meta: { endpoint: '/hotel-api/1.0/checkrates', method: 'POST', status: res.status } }
  },

  async book({ creds, payload, signal }) {
    const tr = payload.traveller
    const res = await http(creds, '/hotel-api/1.0/bookings', {
      method: 'POST', signal,
      body: {
        holder: { name: tr.firstName, surname: tr.lastName },
        rooms: [{ rateKey: payload.raw?.rateKey || payload.providerOfferId, paxes: [{ roomId: 1, type: 'AD', name: tr.firstName, surname: tr.lastName }] }],
        clientReference: payload.reference.slice(0, 20),
        remark: payload.specialRequests || '',
        tolerance: 2,
      },
    })
    const b = res.data.booking
    return { status: b?.status === 'CONFIRMED' ? 'confirmed' : 'pending', providerRef: b?.reference, pnr: b?.reference, meta: { endpoint: '/hotel-api/1.0/bookings', method: 'POST', status: res.status } }
  },

  async retrieve({ creds, payload, signal }) {
    const res = await http(creds, `/hotel-api/1.0/bookings/${encodeURIComponent(payload.providerRef)}`, { signal })
    const b = res.data.booking
    return { found: Boolean(b), status: b?.status === 'CONFIRMED' ? 'confirmed' : b?.status === 'CANCELLED' ? 'cancelled' : 'unknown', meta: { endpoint: '/hotel-api/1.0/bookings/{ref}', status: res.status } }
  },

  async cancel({ creds, payload, signal }) {
    const res = await http(creds, `/hotel-api/1.0/bookings/${encodeURIComponent(payload.providerRef)}?cancellationFlag=CANCELLATION`, { method: 'DELETE', signal })
    return { status: res.data.booking?.status === 'CANCELLED' ? 'cancelled' : 'pending', meta: { endpoint: '/hotel-api/1.0/bookings/{ref}', method: 'DELETE', status: res.status } }
  },
}
