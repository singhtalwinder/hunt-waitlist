import { describe, expect, it } from 'vitest'
import { extractSalary, extractSkills, familiesFromTitles, roleFamilyFromTitle, seniorityFromTitle } from './classify'

describe('seniorityFromTitle', () => {
  it.each([
    ['Software Engineering Intern', 'intern'],
    ['Senior Backend Engineer', 'senior'],
    ['Sr. Data Scientist', 'senior'],
    ['Staff Software Engineer', 'staff'],
    ['Principal Product Designer', 'principal'],
    ['Engineering Manager, Payments', 'manager'],
    ['Director of Engineering', 'director'],
    ['Head of Data', 'director'],
    ['VP of Product', 'executive'],
    ['Junior Frontend Developer', 'junior'],
    ['New Grad Software Engineer', 'junior'],
    ['Software Engineer', null],
    ['Software Engineer II', 'mid'],
    ['Mid-level Frontend Developer', 'mid'],
    ['Tech Lead, Platform', 'senior'],
    ['Product Manager, Payments', null],
    ['Senior Product Manager', 'senior'],
    ['Account Manager', null],
    ['Country Manager', 'manager'],
    ['Site Manager', 'manager'],
    ['Manager, Account Executives', 'manager'],
  ])('%s → %s', (title, expected) => {
    expect(seniorityFromTitle(title)).toBe(expected)
  })
})

describe('roleFamilyFromTitle', () => {
  it.each([
    ['Senior Backend Engineer', 'engineering'],
    ['Machine Learning Engineer', 'ml_ai'],
    ['Data Engineer', 'data'],
    ['Site Reliability Engineer', 'infrastructure'],
    ['Security Engineer', 'security'],
    ['Product Designer', 'design'],
    ['Senior Product Manager', 'product'],
    ['Account Executive, Enterprise', 'sales'],
    ['Customer Success Manager', 'customer'],
    ['Technical Recruiter', 'people'],
    ['Office Manager', 'operations'],
    ['Backend Engineer, Developer & End-user Experience', 'engineering'],
    ['Solutions Engineer', 'sales'],
    ['Technical Support Engineer', 'customer'],
    ['Engineering Manager, Payments', 'engineering'],
    ['Design Engineer', 'engineering'],
    ['Staff Product Manager, Mobile', 'product'],
    ['Product Engineer', 'engineering'],
    ['Registered Nurse - ICU', 'healthcare'],
    ['Elementary School Teacher', 'education'],
    ['Warehouse Associate', 'logistics'],
    ['CDL Truck Driver', 'logistics'],
    ['Electrician', 'skilled_trades'],
    ['Retail Sales Associate', 'retail_hospitality'],
    ['Line Cook', 'retail_hospitality'],
    ['Mechanical Engineer', 'hardware'],
    ['Laboratory Chemist', 'science'],
    ['Clinical Research Associate', 'science'],
    ['Social Worker', 'social_services'],
    ['News Reporter', 'media'],
    ['Site CTO', 'engineering'],
    ['Chief Technology Officer', 'engineering'],
    ['Field CTO', 'engineering'],
    ['CISO', 'security'],
    ['Chief Product Officer', 'product'],
    ['Chief Financial Officer', 'finance'],
    ['Community Manager', 'marketing'],
    ['Commercial Director', 'sales'],
    ['Head of Commercial', 'sales'],
  ])('%s → %s', (title, expected) => {
    expect(roleFamilyFromTitle(title)).toBe(expected)
  })
})

describe('familiesFromTitles', () => {
  it('collects distinct families from titles and skips ones it cannot place', () => {
    expect(familiesFromTitles(['Director of Operations', 'Managing Director', 'Site CTO'])).toEqual(['operations', 'engineering'])
  })
})

describe('extractSkills', () => {
  it('finds canonical skills without false positives', () => {
    const skills = extractSkills('Backend Engineer', 'We use TypeScript, Node.js, PostgreSQL and AWS. Experience with C++ or Golang is a plus. Go to our site.')
    expect(skills).toEqual(expect.arrayContaining(['TypeScript', 'Node.js', 'PostgreSQL', 'AWS', 'C++', 'Go']))
    expect(skills).not.toContain('Java')
    expect(extractSkills('Designer', 'Go to the office and enjoy JavaScript-free days')).not.toContain('Go')
  })
})

describe('extractSalary', () => {
  it.each([
    ['The base salary range is $120,000 - $160,000 per year.', { min: 120000, max: 160000, currency: 'USD' }],
    ['Salary: £60k–£80k + equity', { min: 60000, max: 80000, currency: 'GBP' }],
    ['€70.000 - €90.000 brutto', { min: 70000, max: 90000, currency: 'EUR' }],
    ['USD 150,000 to 190,000', { min: 150000, max: 190000, currency: 'USD' }],
    ['Pay: $95-120k', { min: 95000, max: 120000, currency: 'USD' }],
    ['Salary: A$130,000 - A$160,000', { min: 130000, max: 160000, currency: 'AUD' }],
    ['CTC ₹25,00,000 - ₹35,00,000', null],
    ['Compensation: INR 2,500,000 - 3,500,000 per annum', { min: 2500000, max: 3500000, currency: 'INR' }],
    ['SGD 90,000 to 120,000', { min: 90000, max: 120000, currency: 'SGD' }],
    ['R$ 180.000 - R$ 240.000', { min: 180000, max: 240000, currency: 'BRL' }],
    ['SEK 600 000 - 750 000', { min: 600000, max: 750000, currency: 'SEK' }],
  ])('%s', (text, expected) => {
    expect(extractSalary(text)).toEqual(expected)
  })

  it('ignores hourly rates, missing currencies and nonsense', () => {
    expect(extractSalary('$25 - $35 per hour')).toBeNull()
    expect(extractSalary('120,000 - 160,000')).toBeNull()
    expect(extractSalary('We have 2 - 3 offices')).toBeNull()
    expect(extractSalary('$1 - $5')).toBeNull()
    expect(extractSalary('all 50000 - 60000 of them')).toBeNull()
  })
})
