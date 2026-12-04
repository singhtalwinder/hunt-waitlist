import { describe, expect, it } from 'vitest'
import { extractSkills, roleFamilyFromTitle, seniorityFromTitle } from './classify'
import { normalizeEmploymentType } from './normalize'

describe('multilingual role families', () => {
  it.each([
    ['バックエンドエンジニア', 'engineering'],
    ['シニアプロダクトマネージャー', 'product'],
    ['機械学習エンジニア', 'ml_ai'],
    ['データサイエンティスト', 'data'],
    ['インフラエンジニア', 'infrastructure'],
    ['セキュリティエンジニア', 'security'],
    ['UIデザイナー', 'design'],
    ['経理担当', 'finance'],
    ['人事労務', 'people'],
    ['看護師', 'healthcare'],
    ['ドライバー', 'logistics'],
    ['機械設計', 'hardware'],
    ['백엔드 개발자', 'engineering'],
    ['마케팅 매니저', 'marketing'],
    ['보안 엔지니어', 'security'],
    ['소프트웨어 엔지니어', 'engineering'],
    ['软件工程师', 'engineering'],
    ['产品经理', 'product'],
    ['資深工程師', 'engineering'],
    ['Ingeniero de software', 'engineering'],
    ['Desenvolvedor Backend', 'engineering'],
    ['Entwickler (m/w/d)', 'engineering'],
    ['Responsable marketing', 'marketing'],
    ['Yazılım Mühendisi', 'engineering'],
    ['Разработчик', 'engineering'],
    ['مهندس برمجيات', 'engineering'],
    ['Kỹ sư phần mềm', 'engineering'],
    ['วิศวกรซอฟต์แวร์', 'engineering'],
    ['Chef de projet digital', 'product'],
    ['Security Guard', 'other'],
    ['警備員', 'other'],
    ['Product Designer', 'design'],
    ['プロダクトデザイナー', 'design'],
  ])('%s → %s', (title, family) => {
    expect(roleFamilyFromTitle(title)).toBe(family)
  })

  it('does not read a cook as a project manager, or a guard as cybersecurity', () => {
    expect(roleFamilyFromTitle('Chef de cuisine')).toBe('retail_hospitality')
    expect(roleFamilyFromTitle('Line Cook')).toBe('retail_hospitality')
    expect(roleFamilyFromTitle('Security Engineer')).toBe('security')
  })
})

describe('multilingual seniority', () => {
  it.each([
    ['シニアエンジニア', 'senior'],
    ['新卒エンジニア', 'junior'],
    ['インターン', 'intern'],
    ['エンジニア', null],
    ['バックエンドエンジニア', null],
    ['プロダクトマネージャー', null],
    ['エンジニアリングマネージャー', 'manager'],
    ['本部長', 'director'],
    ['시니어 개발자', 'senior'],
    ['신입 개발자', 'junior'],
    ['高级工程师', 'senior'],
    ['实习软件工程师', 'intern'],
    ['Desenvolvedor Pleno', 'mid'],
    ['Estagiário de Engenharia', 'intern'],
    ['Praktikant (m/w/d)', 'intern'],
  ])('%s → %s', (title, level) => {
    expect(seniorityFromTitle(title)).toBe(level)
  })
})

describe('multilingual employment type', () => {
  it.each([
    ['正社員', 'full_time'],
    ['契約社員', 'contract'],
    ['パート', 'part_time'],
    ['アルバイト', 'part_time'],
    ['派遣', 'temporary'],
    ['インターン', 'internship'],
    ['정규직', 'full_time'],
    ['계약직', 'contract'],
    ['인턴', 'internship'],
    ['全职', 'full_time'],
    ['兼职', 'part_time'],
    ['tiempo completo', 'full_time'],
    ['Vollzeit', 'full_time'],
    ['Teilzeit', 'part_time'],
    ['stagiaire', 'internship'],
  ])('%s → %s', (value, type) => {
    expect(normalizeEmploymentType(value)).toBe(type)
  })
})

describe('skill aliases', () => {
  it('finds tools named in Korean or Japanese', () => {
    expect(extractSkills('백엔드', '파이썬과 리액트 경험')).toEqual(expect.arrayContaining(['Python', 'React']))
    expect(extractSkills('エンジニア', '機械学習の経験')).toContain('Machine Learning')
  })
})
