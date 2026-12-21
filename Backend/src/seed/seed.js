import '../config/env.js'
import bcrypt from 'bcryptjs'
import mongoose from 'mongoose'
import { connectDB } from '../config/db.js'
import { Organization } from '../models/Organization.js'
import { User, Invitation, PasswordReset } from '../models/User.js'
import { Branch, BusinessUnit, Department, CostCentre, Employee, TravelPolicy } from '../models/Structure.js'
import { Booking, Approval, Invoice, ChangeRequest, Document, AuditLog, Notification } from '../models/Operations.js'
import { sha256, randomToken } from '../utils/http.js'
import { seedPlatform } from './platform.js'

let seed = 42
const rand = () => {
  seed = (seed * 16807) % 2147483647
  return (seed - 1) / 2147483646
}
const pick = (arr) => arr[Math.floor(rand() * arr.length)]
const between = (a, b) => Math.round(a + rand() * (b - a))
const daysFromNow = (d, h = 10) => {
  const date = new Date()
  date.setDate(date.getDate() + d)
  date.setHours(h, between(0, 59), 0, 0)
  return date
}

const tinyPdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/MediaBox[0 0 300 144]/Parent 2 0 R>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF')

async function run() {
  await connectDB()
  console.log('Clearing collections...')
  await Promise.all(
    [Organization, User, Invitation, PasswordReset, Branch, BusinessUnit, Department, CostCentre, Employee, TravelPolicy, Booking, Approval, Invoice, ChangeRequest, Document, AuditLog, Notification].map((m) => m.deleteMany({})),
  )

  const acme = await Organization.create({
    legalName: 'Acme Enterprise Limited',
    tradingName: 'Acme Enterprise',
    companyType: 'Private Limited Company',
    industry: 'Information Technology',
    website: 'https://www.acme-demo.com',
    registrationNumber: 'ACME/2020/0012345',
    yearEstablished: 2020,
    slug: 'acmecorp',
    registeredAddress: { country: 'India', street: '501, Acme Tech Park, Andheri Kurla Road', city: 'Mumbai', state: 'Maharashtra', postalCode: '400059' },
    operatingAddress: { country: 'India', street: '501, Acme Tech Park, Andheri Kurla Road', city: 'Mumbai', state: 'Maharashtra', postalCode: '400059' },
    domain: { name: 'acme-demo.com', status: 'verified', verifiedAt: daysFromNow(-55) },
    legal: { entityName: 'Acme Enterprise Limited', jurisdiction: 'India', taxId: '27AABCA1234B1Z5', corporateRegistrationNumber: 'U72200MH2020PTC012345', taxStatus: 'active' },
    billing: { sameAsRegistered: true, address: { country: 'India', street: '501, Acme Tech Park, Andheri Kurla Road', city: 'Mumbai', state: 'Maharashtra', postalCode: '400059' }, contactName: "John D'Souza", email: 'billing@acme-demo.com', phoneCountryCode: '+91', phone: '22 1234 5678', invoiceDelivery: 'email_pdf', ccEmail: 'accounts@acme-demo.com' },
    owner: { fullName: 'Alex Roy', email: 'alex.roy@acme-demo.com' },
    commercial: { contractType: 'Annual Corporate Contract', currencies: ['INR', 'USD', 'EUR'], accountStatus: 'pending_approval', paymentModel: 'postpaid', creditTermsDays: 15, creditLimit: 2500000 },
    onboarding: { status: 'verified', currentStep: 6, completedSteps: [1, 2, 3, 4, 5, 6], submittedAt: daysFromNow(-60) },
    verification: {
      companyInformation: { status: 'verified', verifiedBy: 'GoAhead Mobility' },
      legalEntity: { status: 'verified', verifiedBy: 'GoAhead Mobility' },
      registeredAddress: { status: 'verified', verifiedBy: 'GoAhead Mobility' },
      domain: { status: 'verified', verifiedBy: 'GoAhead Mobility' },
      taxInformation: { status: 'verified', verifiedBy: 'GoAhead Mobility' },
      billing: { status: 'under_review' },
      documents: { status: 'under_review' },
      commercial: { status: 'pending' },
    },
    profileVerifiedAt: daysFromNow(-50),
    status: 'active',
  })
  const org = acme._id

  const policies = await TravelPolicy.insertMany(
    ['Corporate Standard', 'Engineering Standard Policy', 'Sales Travel', 'Leadership Policy'].map((name, i) => ({
      organization: org,
      name,
      version: i === 1 ? 'v2.1' : 'v1.0',
      effectiveFrom: daysFromNow(-200 + i * 20),
      appliedBy: 'Corporate Admin',
      rules: { flightCabin: i === 3 ? 'business' : 'economy', maxHotelPerNight: 6000 + i * 2000, advanceBookingDays: 7, approvalRequiredAbove: 25000 + i * 10000 },
    })),
  )

  const branchDefs = [
    ['Mumbai Head Office', 'ACM-MUM-HO', 'head_office', 'Mumbai', 'Maharashtra', 'India', '400051', 19.07, 72.87, 'Asia/Kolkata'],
    ['Delhi Branch', 'ACM-DEL-01', 'regional_office', 'New Delhi', 'Delhi', 'India', '110001', 28.61, 77.2, 'Asia/Kolkata'],
    ['Bengaluru Branch', 'ACM-BLR-01', 'branch_office', 'Bengaluru', 'Karnataka', 'India', '560001', 12.97, 77.59, 'Asia/Kolkata'],
    ['Hyderabad Branch', 'ACM-HYD-01', 'branch_office', 'Hyderabad', 'Telangana', 'India', '500081', 17.38, 78.48, 'Asia/Kolkata'],
    ['Chennai Branch', 'ACM-CHE-01', 'branch_office', 'Chennai', 'Tamil Nadu', 'India', '600002', 13.08, 80.27, 'Asia/Kolkata'],
    ['Kolkata Branch', 'ACM-KOL-01', 'branch_office', 'Kolkata', 'West Bengal', 'India', '700001', 22.57, 88.36, 'Asia/Kolkata'],
    ['Pune Branch', 'ACM-PUN-01', 'branch_office', 'Pune', 'Maharashtra', 'India', '411001', 18.52, 73.86, 'Asia/Kolkata'],
    ['Ahmedabad Branch', 'ACM-AMD-01', 'sales_office', 'Ahmedabad', 'Gujarat', 'India', '380001', 23.02, 72.57, 'Asia/Kolkata'],
    ['Dubai Branch', 'ACM-DXB-01', 'sales_office', 'Dubai', 'Dubai', 'UAE', '00000', 25.2, 55.27, 'Asia/Dubai'],
    ['Singapore Branch', 'ACM-SIN-01', 'regional_office', 'Singapore', 'Singapore', 'Singapore', '018989', 1.29, 103.85, 'Asia/Singapore'],
    ['London Branch', 'ACM-LON-01', 'regional_office', 'London', 'England', 'United Kingdom', 'EC2M 4AA', 51.51, -0.13, 'Europe/London'],
    ['New York Branch', 'ACM-NYC-01', 'sales_office', 'New York', 'New York', 'United States', '10001', 40.71, -74.0, 'America/New_York'],
  ]
  const branches = await Branch.insertMany(
    branchDefs.map(([name, code, type, city, state, country, postalCode, lat, lng, timezone], i) => ({
      organization: org,
      name,
      code,
      type,
      city,
      state,
      country,
      postalCode,
      addressLine1: i === 0 ? 'Acme Tech Park, 8th Floor, L.B.S. Marg, BKC' : `${between(10, 400)}, Business Centre`,
      timezone,
      phone: `22 ${between(1000, 9999)} ${between(1000, 9999)}`,
      email: `${code.split('-')[1].toLowerCase()}.office@acme-demo.com`,
      location: { lat, lng },
      establishedOn: new Date(2010 + Math.min(i, 14), between(0, 11), 12),
      travelPolicy: i < 10 ? policies[0]._id : undefined,
      status: i === 8 ? 'pending_approval' : i === 11 ? 'inactive' : 'active',
      createdBy: 'Company Admin',
    })),
  )
  const B = (i) => branches[i]._id

  const firstNames = ['Rohit', 'Neha', 'Suresh', 'Kavitha', 'Vikram', 'Arjun', 'Priya', 'James', 'Anjali', 'Rahul', 'Ananya', 'Meera', 'Karan', 'Neeraj', 'Imran', 'Pooja', 'Manish', 'Sunita', 'Anita', 'Rohan', 'Kunal', 'Deepa', 'Sanjay', 'Farah', 'Ishaan', 'Tara', 'Aditya', 'Nisha', 'Varun', 'Lakshmi']
  const lastNames = ['Mehta', 'Kapoor', 'Iyer', 'Reddy', 'Nair', 'Desai', 'Menon', 'Wilson', 'Sharma', 'Rao', 'Malhotra', 'Bansal', 'Khan', 'Agarwal', 'Kapoor', 'Pillai', 'Patel', 'Joshi', 'Shah', 'Verma', 'Gupta', 'Das', 'Singh', 'Chopra']
  const named = [
    ['Rohit', 'Mehta', 'Head of IT', 'manager'], ['Neha', 'Kapoor', 'Branch Manager', 'manager'], ['Suresh', 'Iyer', 'Branch Manager', 'manager'], ['Kavitha', 'Reddy', 'Branch Manager', 'manager'],
    ['Vikram', 'Nair', 'Branch Manager', 'manager'], ['Arjun', 'Desai', 'CTO', 'executive'], ['Priya', 'Menon', 'HR Director', 'manager'], ['James', 'Wilson', 'Regional Manager', 'manager'],
    ['Anjali', 'Sharma', 'Director Finance', 'executive'], ['Priya', 'Sharma', 'Sr. Engineering Manager', 'manager'], ['Rahul', 'Mehta', 'Head - Finance', 'manager'], ['Ananya', 'Rao', 'Head - CX', 'manager'],
    ['Vikram', 'Shah', 'Head - Operations', 'manager'], ['Meera', 'Iyer', 'COO', 'executive'], ['Karan', 'Malhotra', 'Sales Head', 'manager'], ['Neeraj', 'Bansal', 'Legal Counsel', 'manager'],
    ['Rohit', 'Desai', 'Engineering Manager', 'manager'], ['Arjun', 'Nair', 'Marketing Head', 'manager'], ['Alex', 'Roy', 'Company Owner', 'executive'], ['Company', 'Admin', 'Corporate Admin', 'executive'],
  ]
  const employeesData = named.map(([firstName, lastName, designation, grade], i) => ({
    organization: org,
    firstName,
    lastName,
    designation,
    grade,
    email: i === 19 ? 'admin@acme-demo.com' : `${firstName}.${lastName}${i === 9 ? '2' : ''}`.toLowerCase().replace(/[^a-z.0-9]/g, '') + '@acme-demo.com',
    phone: `98${between(10000000, 99999999)}`,
    branch: B(i < 8 ? [0, 1, 2, 3, 4, 0, 0, 10][i] : 0),
    joinedAt: daysFromNow(-between(100, 2000)),
  }))
  const designations = { senior: 'Senior Engineer', staff: 'Engineer', support: 'Support Executive', manager: 'Team Lead' }
  for (let i = 0; i < 160; i += 1) {
    const firstName = pick(firstNames)
    const lastName = pick(lastNames)
    const grade = pick(['senior', 'staff', 'staff', 'support', 'manager'])
    employeesData.push({
      organization: org,
      employeeCode: `ACM${1000 + i}`,
      firstName,
      lastName,
      designation: designations[grade],
      grade,
      email: `${firstName}.${lastName}.${i}`.toLowerCase() + '@acme-demo.com',
      phone: `98${between(10000000, 99999999)}`,
      joinedAt: daysFromNow(-between(1, 1500)),
    })
  }
  const employees = await Employee.insertMany(employeesData)
  const E = (i) => employees[i]._id

  for (let i = 0; i < 8; i += 1) branches[i].manager = E(i)
  branches[8].manager = E(5)
  branches[9].manager = E(6)
  await Promise.all(branches.map((b) => b.save()))

  const buDefs = [
    ['Head Office', 'BU-HO', null, 13, [0]],
    ['Technology', 'BU-TECH', 0, 5, [0, 2, 3]],
    ['Corporate Services', 'BU-CORP', 0, 13, [0, 1, 2, 3]],
    ['Operations', 'BU-OPS', 0, 12, [0, 2, 4, 5, 6]],
    ['Sales & Marketing', 'BU-SM', 0, 14, [0, 1, 7, 8, 9, 10]],
    ['Regional Projects', 'BU-PROJ', 0, 16, [1, 3]],
    ['Customer Experience', 'BU-CX', 2, 11, [0, 2, 4]],
    ['Finance', 'BU-FIN', 2, 10, [0, 1, 2, 3]],
  ]
  const bus = []
  for (const [name, code, parentIdx, ownerIdx, branchIdx] of buDefs) {
    bus.push(
      await BusinessUnit.create({
        organization: org,
        name,
        code,
        parent: parentIdx === null ? undefined : bus[parentIdx]._id,
        level: parentIdx === null ? 1 : buDefs[parentIdx][2] === null ? 2 : 3,
        owner: E(ownerIdx),
        branches: branchIdx.map(B),
        travelPolicy: policies[code === 'BU-TECH' ? 1 : 0]._id,
        effectiveFrom: new Date(new Date().getFullYear(), 0, 1),
        description: `${name} oversees ${name.toLowerCase()} strategy and delivery across the enterprise.`,
        budget: { allocated: between(50, 350) * 100000, utilised: 0 },
        status: code === 'BU-PROJ' ? 'pending_approval' : 'active',
        createdBy: 'Company Admin',
      }),
    )
  }
  const BU = (code) => bus.find((b) => b.code === code)._id

  const deptDefs = [
    ['Finance & Accounts', 'FIN-001', 0, 'BU-FIN', 8, 2], ['Human Resources', 'HR-001', 0, 'BU-CORP', 6, 0], ['Information Technology', 'IT-001', 0, 'BU-TECH', 0, 1],
    ['Legal & Compliance', 'LEG-001', 0, 'BU-CORP', 15, 0], ['Domestic Sales', 'SAL-001', 0, 'BU-SM', 14, 2], ['International Sales', 'SAL-002', 0, 'BU-SM', 7, 2],
    ['Marketing & Communications', 'MKT-001', 1, 'BU-SM', 17, 2], ['Engineering', 'ENG-001', 0, 'BU-TECH', 9, 1], ['Infrastructure & Operations', 'INF-001', 0, 'BU-TECH', 16, 1],
    ['Product Development', 'PRD-001', 2, 'BU-TECH', 5, 1], ['IT Support', 'ITS-001', 3, 'BU-TECH', 3, 1], ['Operations', 'OPS-001', 2, 'BU-OPS', 12, 0],
    ['Logistics', 'LOG-001', 4, 'BU-OPS', 4, 0], ['Procurement', 'PRC-001', 5, 'BU-OPS', 12, 0], ['Facilities', 'FAC-001', 6, 'BU-OPS', 4, 0],
    ['Customer Support', 'CX-001', 2, 'BU-CX', 11, 0], ['Data & Analytics', 'DAT-001', 3, 'BU-TECH', 1, 1], ['Cyber Security', 'SEC-001', 0, 'BU-TECH', 16, 1],
    ['Delhi Sales', 'SAL-003', 1, 'BU-SM', 1, 2], ['Delhi Finance', 'FIN-002', 1, 'BU-FIN', 10, 0], ['Bengaluru HR', 'HR-002', 2, 'BU-CORP', 6, 0],
    ['Hyderabad Projects', 'PRJ-001', 3, 'BU-PROJ', 3, 0], ['Pune Operations', 'OPS-002', 6, 'BU-OPS', 12, 0], ['Gulf Sales', 'SAL-004', 8, 'BU-SM', 5, 2],
  ]
  const departments = await Department.insertMany(
    deptDefs.map(([name, code, branchIdx, buCode, headIdx, policyIdx]) => ({
      organization: org,
      name,
      code,
      branch: B(branchIdx),
      businessUnit: BU(buCode),
      head: E(headIdx),
      assistantManager: code === 'ENG-001' ? E(16) : undefined,
      backupApprover: code === 'ENG-001' ? E(13) : undefined,
      travelPolicy: policies[policyIdx]._id,
      description: `Responsible for ${name.toLowerCase()} functions, delivery and support across the organisation.`,
      budget: { allocated: between(20, 185) * 100000, utilised: 0 },
      status: code === 'OPS-002' ? 'inactive' : 'active',
      createdBy: 'System',
      updatedBy: 'Company Admin',
    })),
  )

  const ccDocs = []
  departments.forEach((d, i) => {
    const base = d.code.split('-')[0]
    ccDocs.push({ organization: org, code: `CC-${base}-${String(i + 1).padStart(2, '0')}`, name: `${d.name} Operations`, department: d._id, branch: d.branch, businessUnit: d.businessUnit, owner: d.head, type: 'primary', budget: d.budget.allocated })
    if (i % 2 === 0) ccDocs.push({ organization: org, code: `CC-${base}-${String(i + 1).padStart(2, '0')}B`, name: `${d.name} Projects`, department: d._id, branch: d.branch, businessUnit: d.businessUnit, owner: d.head, type: 'secondary', budget: Math.round(d.budget.allocated / 3) })
  })
  const costCentres = await CostCentre.insertMany(ccDocs)
  for (const bu of bus) {
    const ccs = costCentres.filter((c) => String(c.businessUnit) === String(bu._id))
    bu.primaryCostCentre = ccs[0]?._id
    bu.secondaryCostCentres = ccs.slice(1, 4).map((c) => c._id)
    await bu.save()
  }

  const activeDepts = departments.filter((d) => d.status === 'active')
  for (let i = 0; i < employees.length; i += 1) {
    const emp = employees[i]
    const dept = i < 20 ? departments.find((d) => String(d.head) === String(emp._id)) || departments[2] : activeDepts[i % activeDepts.length]
    emp.department = dept._id
    emp.branch = dept.branch
    emp.businessUnit = dept.businessUnit
    emp.costCentre = costCentres.find((c) => String(c.department) === String(dept._id))?._id
    await emp.save()
  }

  const hashed = await bcrypt.hash('Admin@12345', 12)
  const admin = await User.create({ organization: org, employee: E(19), email: 'admin@acme-demo.com', passwordHash: hashed, firstName: 'Company', lastName: 'Admin', role: 'corporate_admin', termsAcceptedAt: new Date(), lastLoginAt: new Date() })
  const neha = await User.create({ organization: org, employee: E(1), email: 'neha.kapoor@acme-demo.com', passwordHash: hashed, firstName: 'Neha', lastName: 'Kapoor', role: 'corporate_admin', termsAcceptedAt: new Date() })
  await User.create({ organization: org, employee: E(18), email: 'alex.roy@acme-demo.com', passwordHash: hashed, firstName: 'Alex', lastName: 'Roy', role: 'company_owner', termsAcceptedAt: new Date() })

  // Bookings across the last 7 months and the next month.
  const cities = ['Mumbai', 'Delhi', 'Bengaluru', 'Hyderabad', 'Chennai', 'Pune', 'Kolkata', 'Goa', 'Singapore', 'Dubai', 'Bangkok', 'London']
  const purposes = ['Client Meeting', 'Team Offsite', 'Project Review', 'Design Conference', 'Finance Workshop', 'Office Visit', 'AI Summit', 'HR Workshop', 'Operations Review', 'Sales Kickoff']
  const hotels = ['The Leela Palace', 'Taj Lands End', 'ITC Grand Chola', 'Novotel Juhu', 'Marriott Whitefield', 'Hyatt Regency']
  const bookings = []
  let refN = 1000
  const travellers = employees.slice(0, 120)
  for (let i = 0; i < 260; i += 1) {
    const type = rand() < 0.58 ? 'flight' : rand() < 0.6 ? 'hotel' : 'ground'
    const offset = between(-200, 35)
    const t = pick(travellers)
    const origin = pick(cities)
    let destination = pick(cities)
    if (destination === origin) destination = cities[(cities.indexOf(origin) + 1) % cities.length]
    const intl = ['Singapore', 'Dubai', 'Bangkok', 'London'].includes(destination)
    const amount = type === 'flight' ? between(intl ? 45000 : 5500, intl ? 135000 : 24000) : type === 'hotel' ? between(8000, 60000) : between(900, 6500)
    const outOfPolicy = amount > 90000 || (type === 'hotel' && amount > 45000) || rand() < 0.06
    let status
    if (offset > 0) status = rand() < 0.22 ? 'awaiting_approval' : type === 'ground' ? pick(['request_received', 'supplier_confirmed', 'confirmed']) : pick(['confirmed', 'ticketed', 'ticketed'])
    else status = rand() < 0.07 ? 'cancelled' : type === 'ground' ? pick(['completed', 'confirmed', 'supplier_confirmed', 'request_received']) : 'completed'
    const start = daysFromNow(offset, between(6, 20))
    const end = new Date(start.getTime() + between(0, 4) * 86400000)
    refN += 1
    bookings.push({
      organization: org,
      reference: `${type === 'flight' ? 'FLT' : type === 'hotel' ? 'HTL' : 'CAB'}-${refN}`,
      type,
      traveller: t._id,
      department: t.department,
      branch: t.branch,
      costCentre: t.costCentre,
      origin,
      destination: type === 'hotel' ? origin : type === 'ground' ? `${origin} Airport` : destination,
      hotelName: type === 'hotel' ? `${pick(hotels)}, ${origin}` : undefined,
      purpose: pick(purposes),
      startDate: start,
      endDate: end,
      amount,
      policyStatus: outOfPolicy ? 'out_of_policy' : 'within_policy',
      status,
      pnr: type === 'flight' && ['ticketed', 'completed'].includes(status) ? randomToken(3).toUpperCase() : undefined,
      supplier: type === 'ground' ? pick(['GoRidez', 'CityCabs', 'MetroFleet']) : undefined,
      driverName: type === 'ground' && ['confirmed', 'completed'].includes(status) ? `${pick(firstNames)} Kumar` : undefined,
      vehicle: type === 'ground' && ['confirmed', 'completed'].includes(status) ? pick(['Toyota Innova', 'Maruti Dzire', 'Honda City']) : undefined,
      events: [
        {
          type: type === 'flight' ? 'flight.booked' : type === 'hotel' ? 'hotel.booked' : status === 'supplier_confirmed' ? 'supplier.confirmed' : status === 'confirmed' ? 'cab.confirmed' : 'cab.requested',
          message: type === 'flight' ? 'Flight booked' : type === 'hotel' ? 'Hotel booked' : status === 'supplier_confirmed' ? 'Supplier confirmed' : status === 'confirmed' ? 'Cab booking confirmed' : 'Cab request received',
          actor: `${t.firstName} ${t.lastName}`,
          at: daysFromNow(Math.min(offset, 0) - between(1, 10)),
        },
      ],
      createdAt: daysFromNow(Math.min(offset, 0) - between(1, 14)),
    })
  }
  const insertedBookings = await Booking.insertMany(bookings)
  await Approval.insertMany(
    insertedBookings
      .filter((b) => b.status === 'awaiting_approval')
      .map((b) => ({ organization: org, booking: b._id, traveller: b.traveller, approver: E(19), amount: b.amount, policyStatus: b.policyStatus, status: 'pending', requestedAt: daysFromNow(-between(0, 6)) })),
  )

  const spendByDept = await Booking.aggregate([{ $match: { organization: org, status: { $in: ['completed', 'confirmed', 'ticketed', 'supplier_confirmed'] } } }, { $group: { _id: '$department', t: { $sum: '$amount' } } }])
  for (const row of spendByDept) await Department.updateOne({ _id: row._id }, { $set: { 'budget.utilised': row.t } })

  const invoices = []
  for (let i = 0; i < 26; i += 1) {
    const issued = daysFromNow(-between(5, 180))
    const due = new Date(issued.getTime() + 15 * 86400000)
    const amount = between(150000, 650000)
    const state = i < 14 ? 'paid' : i < 22 ? 'due' : 'overdue'
    invoices.push({
      organization: org,
      number: `GAM-INV-${2025000 + i}`,
      issuedAt: state === 'due' ? daysFromNow(-between(1, 8)) : issued,
      dueDate: state === 'due' ? daysFromNow(between(3, 25)) : state === 'overdue' ? daysFromNow(-between(3, 30)) : due,
      amount,
      paidAmount: state === 'paid' ? amount : 0,
      status: state,
    })
  }
  await Invoice.insertMany(invoices)

  const cr = (doc) => ({ organization: org, requestedBy: neha._id, requestedByName: 'Neha Kapoor', status: 'pending', ...doc })
  const eng = departments.find((d) => d.code === 'ENG-001')
  const it = departments.find((d) => d.code === 'IT-001')
  const tech = bus.find((b) => b.code === 'BU-TECH')
  const proj = bus.find((b) => b.code === 'BU-PROJ')
  const pendingCc = await CostCentre.create({ organization: org, code: 'CC-ENG-03', name: 'Platform Reliability', department: eng._id, branch: eng.branch, businessUnit: eng.businessUnit, owner: eng.head, type: 'secondary', status: 'pending_approval' })
  await ChangeRequest.insertMany([
    cr({ entityType: 'branch', entity: branches[8]._id, entityName: 'Dubai Branch', requestType: 'create_branch', summary: 'New branch setup request', payload: { set: { status: 'active' }, createdEntity: true }, requestedByName: 'Arjun Desai', createdAt: daysFromNow(-1) }),
    cr({ entityType: 'branch', entity: branches[1]._id, entityName: 'Delhi Branch', requestType: 'update_branch', summary: 'Address and contact update', payload: { set: { addressLine1: 'Tower B, Connaught Place', phone: '11 4567 8901' } }, changes: [{ field: 'addressLine1', label: 'Address line 1', from: branches[1].addressLine1, to: 'Tower B, Connaught Place' }], createdAt: daysFromNow(-2) }),
    cr({ entityType: 'branch', entity: branches[2]._id, entityName: 'Bengaluru Branch', requestType: 'change_branch_manager', summary: 'New manager assignment: Kavitha Reddy', payload: { set: { manager: E(3) } }, changes: [{ field: 'manager', label: 'Branch manager', from: 'Suresh Iyer', to: 'Kavitha Reddy' }], requestedByName: 'Suresh Iyer', createdAt: daysFromNow(-3) }),
    cr({ entityType: 'department', entity: eng._id, entityName: 'Engineering', requestType: 'change_department_head', summary: 'Change head from Priya Sharma to Rohit Desai', payload: { set: { head: E(16) } }, changes: [{ field: 'head', label: 'Department head', from: 'Priya Sharma', to: 'Rohit Desai' }], requestedByName: 'Rohit Desai', createdAt: daysFromNow(-1) }),
    cr({ entityType: 'costCentre', entity: pendingCc._id, entityName: 'CC-ENG-03 – Platform Reliability', requestType: 'add_cost_centre', summary: 'Add cost centre CC-ENG-03 to Engineering', payload: { createdEntity: true }, requestedByName: 'Meera Iyer', createdAt: daysFromNow(-2) }),
    cr({ entityType: 'department', entity: it._id, entityName: 'Information Technology', requestType: 'update_department', summary: 'Update department description', payload: { set: { description: 'Responsible for IT infrastructure, application development, security, helpdesk and digital enablement across the organisation.' } }, createdAt: daysFromNow(-3) }),
    cr({ entityType: 'businessUnit', entity: tech._id, entityName: 'Technology', requestType: 'change_business_unit_owner', summary: 'Arjun Desai to Rohit Mehta', payload: { set: { owner: E(0) } }, changes: [{ field: 'owner', label: 'Business unit head', from: 'Arjun Desai', to: 'Rohit Mehta' }], requestedByName: 'Rohit Mehta', createdAt: daysFromNow(-1) }),
    cr({ entityType: 'businessUnit', entity: proj._id, entityName: 'Regional Projects', requestType: 'create_business_unit', summary: 'Create business unit BU-PROJ', payload: { createdEntity: true }, requestedByName: 'Meera Iyer', createdAt: daysFromNow(-2) }),
    cr({ entityType: 'organization', entity: org, entityName: acme.legalName, requestType: 'credit_limit_change', summary: 'Credit limit increase', requiresPlatformApproval: true, changes: [{ field: 'creditLimit', label: 'Credit limit', from: '1500000', to: '2500000' }], requestedByName: "John D'Souza", createdAt: daysFromNow(-12) }),
    cr({ entityType: 'organization', entity: org, entityName: acme.legalName, requestType: 'commercial_update', summary: 'Annual Corporate Contract requested', requiresPlatformApproval: true, changes: [{ field: 'contractType', label: 'Contract type', from: 'Pay-as-you-go', to: 'Annual Corporate Contract' }], requestedByName: 'Company Admin', createdAt: daysFromNow(-30) }),
    { organization: org, entityType: 'organization', entity: org, entityName: acme.legalName, requestType: 'update_billing', summary: 'Updated billing', changes: [{ field: 'email', label: 'Billing contact email', from: 'billing@oldmail.com', to: 'billing@acme-demo.com' }], requestedByName: "John D'Souza", status: 'approved', decidedBy: 'Auto-applied', createdAt: daysFromNow(-12) },
    { organization: org, entityType: 'organization', entity: org, entityName: acme.legalName, requestType: 'update_legal', summary: 'Updated legal', changes: [{ field: 'entityName', label: 'Legal entity name', from: 'Acme Enterprise Pvt Ltd', to: 'Acme Enterprise Limited' }], requestedByName: 'Company Admin', status: 'approved', decidedBy: 'GoAhead Mobility', createdAt: daysFromNow(-20) },
    { organization: org, entityType: 'organization', entity: org, entityName: acme.legalName, requestType: 'update_registeredAddress', summary: 'Updated address', changes: [{ field: 'postalCode', label: 'Registered address', from: '*** Mumbai, 400058', to: '*** Mumbai, 400059' }], requestedByName: 'Company Admin', status: 'approved', decidedBy: 'GoAhead Mobility', createdAt: daysFromNow(-22) },
    { organization: org, entityType: 'organization', entity: org, entityName: acme.legalName, requestType: 'update_overview', summary: 'Updated overview', changes: [{ field: 'website', label: 'Company website', from: 'www.oldsite.com', to: 'www.acme-demo.com' }], requestedByName: 'Company Admin', status: 'approved', decidedBy: 'Auto-applied', createdAt: daysFromNow(-30) },
  ])

  const docs = [
    ['organization', org, 'Certificate of Incorporation', 'COI_AcmeEnterprise.pdf', 'verified', null, -60],
    ['organization', org, 'GST Registration Certificate', 'GST_Acme_27AABCA1234B1Z5.pdf', 'verified', null, -60],
    ['organization', org, 'PAN Card', 'PAN_AABCA1234B.pdf', 'verified', null, -60],
    ['organization', org, 'Tax Registration Certificate', 'TRC_Maharashtra.pdf', 'verified', 300, -57],
    ['organization', org, 'Corporate Contract', 'Contract_GoAhead_2025.pdf', 'under_review', 330, -30],
    ['department', eng._id, 'Policy', 'Engineering Department Policy Addendum.pdf', 'verified', null, -50],
    ['department', eng._id, 'Document', 'Engineering Org Chart FY 2025.pdf', 'verified', null, -55],
    ['businessUnit', tech._id, 'PDF', 'Technology Org Structure 2025.pdf', 'verified', null, -18],
    ['businessUnit', tech._id, 'PDF', 'Technology Policy Addendum v2.1.pdf', 'verified', null, -25],
    ['branch', branches[0]._id, 'Lease Agreement', 'Mumbai_HO_Lease.pdf', 'verified', 400, -90],
  ]
  await Document.insertMany(
    docs.map(([entityType, entity, docType, fileName, status, expiry, created]) => ({
      organization: org,
      entityType,
      entity,
      docType,
      fileName,
      mimeType: 'application/pdf',
      size: tinyPdf.length,
      data: tinyPdf,
      status,
      expiryDate: expiry ? daysFromNow(expiry) : undefined,
      uploadedBy: pick(['Company Admin', 'Meera Iyer', 'Finance Team']),
      createdAt: daysFromNow(created),
    })),
  )

  const log = (entityType, entity, entityName, action, message, actorNameV, d) => ({ organization: org, actorName: actorNameV, action, entityType, entity, entityName, message, ip: '103.24.16.45', createdAt: daysFromNow(d) })
  await AuditLog.insertMany([
    log('organization', org, acme.legalName, 'organization.updated', 'Profile information updated', 'Company Admin', -12),
    log('organization', org, 'TRC_Maharashtra.pdf', 'document.uploaded', 'Document uploaded: TRC_Maharashtra.pdf', 'Company Admin', -40),
    log('organization', org, 'acme-demo.com', 'domain.verified', 'Domain verified: acme-demo.com', 'Company Admin', -55),
    log('organization', org, acme.legalName, 'onboarding.submitted', 'Onboarding submitted', "John D'Souza", -60),
    log('branch', branches[8]._id, 'Dubai Branch', 'branch.created', 'Dubai Branch created', 'Arjun Desai', -1),
    log('branch', branches[1]._id, 'Delhi Branch', 'branch.updated', 'Delhi Branch details updated', 'Neha Kapoor', -2),
    log('branch', branches[2]._id, 'Bengaluru Branch', 'branch.manager_changed', 'Branch manager changed', 'Company Admin', -2),
    log('branch', branches[0]._id, 'Mumbai Head Office', 'branch.updated', 'Cost centre mapping updated', 'Rohit Mehta', -3),
    log('branch', branches[3]._id, 'Hyderabad Branch', 'branch.activated', 'Hyderabad Branch activated', 'Company Admin', -5),
    log('department', it._id, 'Information Technology', 'department.updated', "Department 'Information Technology' updated", 'Company Admin', -1),
    log('employee', E(25), 'Employee', 'employee.added', "New employee John D'Souza added to IT department", 'Rohit Mehta', -1),
    log('costCentre', costCentres[4]._id, 'CC-IT-003', 'costCentre.created', 'Cost centre CC-IT-003 created under IT Department', 'Rohit Mehta', -2),
    log('employee', E(30), 'Employee', 'employee.moved', 'Employee Ananya Singh moved from Marketing to HR', 'Priya Menon', -3),
    log('department', eng._id, 'Engineering', 'department.head_updated', 'Department head updated', 'Company Admin', -1),
    log('department', eng._id, 'Engineering', 'costCentre.added', 'Cost centre CC-ENG-02 added', 'Rohit Desai', -2),
    log('department', eng._id, 'Engineering', 'employee.transferred', 'Kunal Joshi transferred from Operations', 'Meera Iyer', -2),
    log('department', eng._id, 'Engineering', 'policy.updated', 'Travel policy changed from v2.0 to v2.1', 'Corporate Admin', -3),
    log('businessUnit', tech._id, 'Technology', 'businessUnit.head_changed', 'Business unit head change requested', 'Rohit Mehta', -1),
    log('businessUnit', tech._id, 'Technology', 'costCentre.added', 'Cost centre CC-TECH-05 added', 'Meera Iyer', -2),
    log('businessUnit', tech._id, 'Technology', 'department.added', 'Cyber Security added under Technology', 'Company Admin', -3),
  ])

  await Notification.insertMany([
    { organization: org, title: 'Approvals pending', message: 'Trips are waiting for your approval.', kind: 'approval', link: '/dashboard' },
    { organization: org, title: 'Invoice overdue', message: 'Invoices are past their due date.', kind: 'invoice', link: '/dashboard' },
    { organization: org, title: 'Branch request', message: 'Dubai Branch creation awaits review.', kind: 'system', link: '/organisation/branches' },
    { organization: org, title: 'Department head change', message: 'Engineering head change requested.', kind: 'system', link: '/organisation/departments' },
  ])

  // Second tenant: a company still in onboarding, reachable via an owner invitation.
  const northwind = await Organization.create({ legalName: 'Northwind Logistics Pvt Ltd', slug: 'northwind', domain: { name: 'northwind-demo.com' } })
  const ownerToken = randomToken()
  await Invitation.create({
    organization: northwind._id,
    email: 'david.miller@northwind-demo.com',
    role: 'company_owner',
    invitedByName: 'Sarah Johnson',
    invitedByEmail: 'sarah.johnson@goaheadmobility.com',
    tokenHash: sha256(ownerToken),
    expiresAt: daysFromNow(7, 23),
  })
  const employeeToken = randomToken()
  await Invitation.create({
    organization: org,
    email: 'daniel.r@acme-demo.com',
    role: 'corporate_admin',
    invitedBy: admin._id,
    invitedByName: 'Company Admin',
    invitedByEmail: 'admin@acme-demo.com',
    tokenHash: sha256(employeeToken),
    expiresAt: daysFromNow(7, 23),
  })

  await seedPlatform({ reset: true })
  console.log('\nSeed complete.')
  console.log('  Sign in:  admin@acme-demo.com / Admin@12345 (Corporate Admin, Acme)')
  console.log('  Also:     neha.kapoor@acme-demo.com, alex.roy@acme-demo.com (same password)')
  console.log(`  Owner activation (Northwind onboarding): /activate?token=${ownerToken}`)
  console.log(`  Admin activation (Acme):                 /activate?token=${employeeToken}`)
  console.log('  Or use "Resend invitation" with david.miller@northwind-demo.com to get a fresh link in dev.\n')
  await mongoose.disconnect()
}

run().catch(async (err) => {
  console.error(err)
  await mongoose.disconnect()
  process.exit(1)
})
