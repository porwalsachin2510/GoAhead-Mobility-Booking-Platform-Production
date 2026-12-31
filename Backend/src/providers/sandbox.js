import crypto from 'node:crypto'

// GoAhead test inventory used before supplier certification. Results are deterministic for the same
// criteria, flagged `sandbox: true`, and the adapter is disabled when NODE_ENV=production.
function rng(seed) {
  let h = crypto.createHash('sha256').update(seed).digest().readUInt32BE(0)
  return () => {
    h ^= h << 13; h ^= h >>> 17; h ^= h << 5
    return ((h >>> 0) % 10000) / 10000
  }
}

const AIRLINES = [['SQ', 'Singapore Airlines'], ['EK', 'Emirates'], ['QR', 'Qatar Airways'], ['AI', 'Air India'], ['6E', 'IndiGo'], ['EY', 'Etihad Airways'], ['TG', 'Thai Airways']]
const HOTELS = ['Grand Harbour Hotel', 'City Central Suites', 'Parkview Business Hotel', 'Riverside Residency', 'Skyline Tower Hotel', 'Metro Express Inn', 'Bayfront Executive', 'Garden Court Hotel']
const VEHICLES = [['Sedan', 3, 2, 32], ['Executive Sedan', 3, 2, 48], ['SUV', 4, 3, 60], ['Van (7 Seater)', 7, 6, 78], ['Shuttle Bus (12 Seater)', 12, 12, 120]]

const addMin = (date, min) => new Date(new Date(date).getTime() + min * 60000).toISOString()

function flights(p) {
  const r = rng(`${p.from}${p.to}${p.departDate}${p.returnDate}${p.cabin}`)
  const mult = { economy: 1, premium_economy: 1.6, business: 3.2, first: 5 }[p.cabin || 'economy'] || 1
  return Array.from({ length: 12 }, (_, i) => {
    const [code, name] = AIRLINES[Math.floor(r() * AIRLINES.length)]
    const stops = r() > 0.6 ? 1 : 0
    const dur = 120 + Math.floor(r() * 420) + stops * 90
    const dep = `${p.departDate}T${String(5 + Math.floor(r() * 17)).padStart(2, '0')}:${r() > 0.5 ? '30' : '05'}:00`
    const leg = (from, to, at) => ({ durationMin: dur, stops, segments: [{ carrier: code, carrierName: name, flightNumber: `${code} ${100 + Math.floor(r() * 800)}`, aircraft: r() > 0.5 ? 'Airbus A350-900' : 'Boeing 787-9', from, to, departAt: at, arriveAt: addMin(at, dur) }] })
    const itineraries = [leg(p.from, p.to, dep)]
    if (p.returnDate) itineraries.push(leg(p.to, p.from, `${p.returnDate}T${String(8 + Math.floor(r() * 12)).padStart(2, '0')}:15:00`))
    const amount = Math.round((180 + r() * 600) * mult * (p.returnDate ? 1.8 : 1) * (Number(p.adults) || 1) * 100) / 100
    const brand = ['Lite', 'Value', 'Flex'][i % 3]
    return {
      sandbox: true, providerOfferId: `SBX-FL-${i}-${crypto.createHash('md5').update(dep + i).digest('hex').slice(0, 8)}`, carrier: name, carrierCode: code, itineraries,
      cabin: p.cabin || 'economy', fareBrand: brand, baggage: brand === 'Lite' ? '20kg' : brand === 'Value' ? '30kg' : '35kg', seatsLeft: 1 + Math.floor(r() * 9),
      refundable: brand === 'Flex', changeFee: brand === 'Flex' ? 0 : brand === 'Value' ? 200 : 300, lastTicketingDate: addMin(new Date(), 60 * (6 + Math.floor(r() * 40))),
      supplierAmount: amount, baseAmount: Math.round(amount * 0.82 * 100) / 100, supplierCurrency: p.currency || 'USD', raw: { sandbox: true },
    }
  })
}

function hotels(p) {
  const r = rng(`${p.cityCode}${p.checkIn}${p.checkOut}${p.rooms}`)
  const nights = Math.max(1, Math.round((new Date(p.checkOut) - new Date(p.checkIn)) / 86400000))
  return HOTELS.flatMap((name, i) => {
    const stars = 3 + Math.floor(r() * 3)
    const nightly = 70 + stars * 40 + Math.floor(r() * 120)
    return ['Deluxe Room', 'Premier Room', 'Club Room'].slice(0, 2 + (i % 2)).map((room, j) => ({
      sandbox: true, providerOfferId: `SBX-HT-${i}-${j}-${crypto.createHash('md5').update(name + p.checkIn + j).digest('hex').slice(0, 8)}`, hotelId: `SBX${1000 + i}`,
      hotelName: `${name} ${String(p.cityCode || '').toUpperCase()}`.trim(), stars, cityCode: p.cityCode, zone: ['City Centre', 'Business District', 'Airport', 'Waterfront'][i % 4],
      distanceKm: Math.round(r() * 80) / 10, rating: Math.round((7 + r() * 2.8) * 10) / 10, roomType: room, boardType: r() > 0.4 ? 'Breakfast' : 'Room Only', refundable: j === 0 || r() > 0.5,
      cancelDeadline: addMin(p.checkIn, -2 * 24 * 60), nights, supplierAmount: Math.round(nightly * (1 + j * 0.22) * nights * (Number(p.rooms) || 1) * 100) / 100, supplierCurrency: p.currency || 'USD', raw: { sandbox: true },
    }))
  })
}

function ground(p) {
  const r = rng(`${p.pickup}${p.dropoff}${p.date}${p.time}`)
  const km = 8 + Math.floor(r() * 30)
  return VEHICLES.filter(([, seats]) => seats >= Number(p.passengers || 1)).map(([name, seats, bags, base], i) => ({
    sandbox: true, providerOfferId: `SBX-GT-${i}-${crypto.createHash('md5').update(name + p.date + p.pickup).digest('hex').slice(0, 8)}`, vehicleClass: name, seats, bags,
    features: ['A/C', i > 0 ? 'Leather Seats' : '4 Doors'], dispatchType: i % 2 ? 'Supplier API' : 'Direct Dispatch', etaMin: 8 + Math.floor(r() * 12), distanceKm: km,
    supplierAmount: Math.round((base + km * 0.6) * 100) / 100, supplierCurrency: p.currency || 'USD', raw: { sandbox: true },
  }))
}

export function sandbox(vertical) {
  return {
    configured: () => true,
    supports_flight: vertical === 'flight',
    supports_hotel: vertical === 'hotel',
    supports_ground: vertical === 'ground',
    async health() {
      return { ok: true, meta: { endpoint: 'sandbox://health', status: 200 } }
    },
    async search({ payload }) {
      const offers = vertical === 'flight' ? flights(payload) : vertical === 'hotel' ? hotels(payload) : ground(payload)
      return { offers, meta: { endpoint: `sandbox://${vertical}/search`, status: 200, summary: { count: offers.length } } }
    },
    async price_recheck({ payload }) {
      const drift = rng(payload.providerOfferId + new Date().toISOString().slice(0, 13))() > 0.75 ? 1.025 : 1
      return { available: true, supplierAmount: Math.round(payload.supplierAmount * drift * 100) / 100, supplierCurrency: payload.supplierCurrency, meta: { endpoint: `sandbox://${vertical}/recheck`, status: 200 } }
    },
    async book({ payload }) {
      const code = crypto.randomBytes(3).toString('hex').toUpperCase()
      return { status: 'confirmed', providerRef: `SBX-${code}`, pnr: code, ticketingDeadline: payload.lastTicketingDate, meta: { endpoint: `sandbox://${vertical}/book`, method: 'POST', status: 201 } }
    },
    async retrieve({ payload }) {
      return { found: Boolean(payload.providerRef), status: payload.providerRef ? 'confirmed' : 'unknown', meta: { endpoint: `sandbox://${vertical}/retrieve`, status: 200 } }
    },
    async cancel() {
      return { status: 'cancelled', meta: { endpoint: `sandbox://${vertical}/cancel`, method: 'DELETE', status: 200 } }
    },
  }
}
