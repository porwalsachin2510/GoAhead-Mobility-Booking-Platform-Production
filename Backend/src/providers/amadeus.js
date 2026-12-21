// Amadeus for Developers (Self-Service). Test base: https://test.api.amadeus.com
// Docs: https://developers.amadeus.com/self-service
const tokens = new Map()

async function http(creds, path, { method = 'GET', body, signal, token, form } = {}) {
  const res = await fetch(`${creds.baseUrl}${path}`, {
    method,
    signal,
    headers: form
      ? { 'Content-Type': 'application/x-www-form-urlencoded' }
      : { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: form ? new URLSearchParams(form) : body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data?.errors?.[0]?.detail || data?.error_description || `Amadeus HTTP ${res.status}`)
    err.httpStatus = res.status
    throw err
  }
  return { data, status: res.status }
}

async function token(creds, signal) {
  const cached = tokens.get(creds.clientId)
  if (cached && cached.exp > Date.now() + 30000) return cached.value
  const { data } = await http(creds, '/v1/security/oauth2/token', { method: 'POST', signal, form: { grant_type: 'client_credentials', client_id: creds.clientId, client_secret: creds.clientSecret } })
  tokens.set(creds.clientId, { value: data.access_token, exp: Date.now() + data.expires_in * 1000 })
  return data.access_token
}

const minutes = (iso) => {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?/.exec(iso || '')
  return m ? Number(m[1] || 0) * 60 + Number(m[2] || 0) : 0
}

function normalizeFlight(o, dict) {
  const itin = o.itineraries.map((it) => ({
    durationMin: minutes(it.duration),
    stops: it.segments.length - 1,
    segments: it.segments.map((s) => ({
      carrier: s.carrierCode, carrierName: dict?.carriers?.[s.carrierCode] || s.carrierCode, flightNumber: `${s.carrierCode} ${s.number}`,
      aircraft: dict?.aircraft?.[s.aircraft?.code] || s.aircraft?.code, from: s.departure.iataCode, to: s.arrival.iataCode,
      departAt: s.departure.at, arriveAt: s.arrival.at, terminalFrom: s.departure.terminal, terminalTo: s.arrival.terminal,
    })),
  }))
  const tp = o.travelerPricings?.[0]
  return {
    providerOfferId: o.id,
    carrier: itin[0].segments[0].carrierName,
    carrierCode: itin[0].segments[0].carrier,
    itineraries: itin,
    cabin: tp?.fareDetailsBySegment?.[0]?.cabin?.toLowerCase() || 'economy',
    fareBrand: tp?.fareDetailsBySegment?.[0]?.brandedFare || tp?.fareDetailsBySegment?.[0]?.fareBasis,
    baggage: tp?.fareDetailsBySegment?.[0]?.includedCheckedBags?.weight ? `${tp.fareDetailsBySegment[0].includedCheckedBags.weight}kg` : tp?.fareDetailsBySegment?.[0]?.includedCheckedBags?.quantity ? `${tp.fareDetailsBySegment[0].includedCheckedBags.quantity} bag` : 'Check fare rules',
    seatsLeft: o.numberOfBookableSeats,
    refundable: false,
    lastTicketingDate: o.lastTicketingDate,
    supplierAmount: Number(o.price.grandTotal),
    baseAmount: Number(o.price.base),
    supplierCurrency: o.price.currency,
    raw: o,
  }
}

export const amadeus = {
  configured: (c) => Boolean(c.clientId && c.clientSecret && c.baseUrl),
  supports_flight: true,
  supports_hotel: true,
  supports_ground: false,

  async health({ creds, signal }) {
    await token(creds, signal)
    return { ok: true, meta: { endpoint: '/v1/security/oauth2/token', method: 'POST', status: 200 } }
  },

  async search({ creds, payload, signal }) {
    const t = await token(creds, signal)
    if (payload.vertical === 'hotel') {
      const list = await http(creds, `/v1/reference-data/locations/hotels/by-city?cityCode=${encodeURIComponent(payload.cityCode)}&radius=20&radiusUnit=KM`, { signal, token: t })
      const ids = (list.data.data || []).slice(0, 20).map((h) => h.hotelId)
      if (!ids.length) return { offers: [], meta: { endpoint: '/v1/reference-data/locations/hotels/by-city', status: 200, summary: { count: 0 } } }
      const q = new URLSearchParams({ hotelIds: ids.join(','), adults: String(payload.adults || 1), checkInDate: payload.checkIn, checkOutDate: payload.checkOut, roomQuantity: String(payload.rooms || 1), currency: payload.currency || 'USD', bestRateOnly: 'false' })
      const res = await http(creds, `/v3/shopping/hotel-offers?${q}`, { signal, token: t })
      const offers = (res.data.data || []).flatMap((h) =>
        (h.offers || []).slice(0, 4).map((of) => ({
          providerOfferId: of.id, hotelId: h.hotel.hotelId, hotelName: h.hotel.name, cityCode: h.hotel.cityCode, latitude: h.hotel.latitude, longitude: h.hotel.longitude,
          roomType: of.room?.typeEstimated?.category?.replace(/_/g, ' ') || of.room?.type, roomDescription: of.room?.description?.text, boardType: of.boardType || 'ROOM_ONLY',
          refundable: of.policies?.cancellations?.[0]?.type !== 'FULL_STAY' && Boolean(of.policies?.cancellations?.[0]?.deadline), cancelDeadline: of.policies?.cancellations?.[0]?.deadline,
          supplierAmount: Number(of.price.total), supplierCurrency: of.price.currency, raw: of,
        })),
      )
      return { offers, meta: { endpoint: '/v3/shopping/hotel-offers', status: 200, summary: { count: offers.length } } }
    }
    const q = new URLSearchParams({ originLocationCode: payload.from, destinationLocationCode: payload.to, departureDate: payload.departDate, adults: String(payload.adults || 1), max: '30', currencyCode: payload.currency || 'USD' })
    if (payload.returnDate) q.set('returnDate', payload.returnDate)
    if (payload.children) q.set('children', String(payload.children))
    if (payload.infants) q.set('infants', String(payload.infants))
    if (payload.cabin) q.set('travelClass', payload.cabin.toUpperCase())
    if (payload.nonStop) q.set('nonStop', 'true')
    const res = await http(creds, `/v2/shopping/flight-offers?${q}`, { signal, token: t })
    const offers = (res.data.data || []).map((o) => normalizeFlight(o, res.data.dictionaries))
    return { offers, meta: { endpoint: '/v2/shopping/flight-offers', status: 200, summary: { count: offers.length } } }
  },

  async price_recheck({ creds, payload, signal }) {
    const t = await token(creds, signal)
    if (payload.vertical === 'hotel') {
      const res = await http(creds, `/v3/shopping/hotel-offers/${encodeURIComponent(payload.providerOfferId)}`, { signal, token: t })
      const of = res.data.data?.offers?.[0]
      return { available: Boolean(of), supplierAmount: Number(of?.price?.total), supplierCurrency: of?.price?.currency, raw: of, meta: { endpoint: '/v3/shopping/hotel-offers/{id}', status: 200 } }
    }
    const res = await http(creds, '/v1/shopping/flight-offers/pricing', { method: 'POST', signal, token: t, body: { data: { type: 'flight-offers-pricing', flightOffers: [payload.raw] } } })
    const priced = res.data.data?.flightOffers?.[0]
    return { available: Boolean(priced), supplierAmount: Number(priced?.price?.grandTotal), supplierCurrency: priced?.price?.currency, raw: priced, meta: { endpoint: '/v1/shopping/flight-offers/pricing', method: 'POST', status: 200 } }
  },

  async book({ creds, payload, signal }) {
    const t = await token(creds, signal)
    const tr = payload.traveller
    if (payload.vertical === 'hotel') {
      const res = await http(creds, '/v1/booking/hotel-bookings', {
        method: 'POST', signal, token: t,
        body: { data: { offerId: payload.providerOfferId, guests: [{ name: { title: 'MR', firstName: tr.firstName, lastName: tr.lastName }, contact: { phone: tr.phone || '+6500000000', email: tr.email } }], payments: [{ method: 'creditCard', card: payload.paymentCard }] } },
      })
      const b = res.data.data?.[0]
      return { status: 'confirmed', providerRef: b?.providerConfirmationId || b?.id, pnr: b?.associatedRecords?.[0]?.reference, meta: { endpoint: '/v1/booking/hotel-bookings', method: 'POST', status: res.status } }
    }
    const res = await http(creds, '/v1/booking/flight-orders', {
      method: 'POST', signal, token: t,
      body: { data: { type: 'flight-order', flightOffers: [payload.raw], travelers: [{ id: '1', dateOfBirth: tr.dateOfBirth || '1990-01-01', name: { firstName: tr.firstName, lastName: tr.lastName }, gender: (tr.gender || 'MALE').toUpperCase() === 'FEMALE' ? 'FEMALE' : 'MALE', contact: { emailAddress: tr.email, phones: [{ deviceType: 'MOBILE', countryCallingCode: String(tr.phoneCountryCode || '+65').replace('+', ''), number: tr.phone || '00000000' }] } }] } },
    })
    const order = res.data.data
    return { status: 'confirmed', providerRef: order?.id, pnr: order?.associatedRecords?.[0]?.reference, ticketingDeadline: order?.flightOffers?.[0]?.lastTicketingDate, meta: { endpoint: '/v1/booking/flight-orders', method: 'POST', status: res.status } }
  },

  async retrieve({ creds, payload, signal }) {
    const t = await token(creds, signal)
    const res = await http(creds, `/v1/booking/flight-orders/${encodeURIComponent(payload.providerRef)}`, { signal, token: t })
    return { found: Boolean(res.data.data), status: res.data.data ? 'confirmed' : 'unknown', raw: res.data.data, meta: { endpoint: '/v1/booking/flight-orders/{id}', status: 200 } }
  },

  async cancel({ creds, payload, signal }) {
    const t = await token(creds, signal)
    await http(creds, `/v1/booking/flight-orders/${encodeURIComponent(payload.providerRef)}`, { method: 'DELETE', signal, token: t })
    return { status: 'cancelled', meta: { endpoint: '/v1/booking/flight-orders/{id}', method: 'DELETE', status: 204 } }
  },
}
