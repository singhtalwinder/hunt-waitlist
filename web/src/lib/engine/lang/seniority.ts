import { compileTerms, foldTitle } from './text'
import type { Seniority } from '../classify'

/**
 * Same ladder and people-manager guard as the English rules. First match wins. Product / account / program
 * "managers" stay individual contributors, in every language.
 */
const IC_MANAGER = compileTerms([
  'product manager*|account manager*|program manager*|project manager*|office manager*|community manager*|property manager*|facility manager*|brand manager*|marketing manager*|product owner*',
  'プロダクトマネージャー|プロダクトマネージャ|プロジェクトマネージャー|プロジェクトマネージャ|アカウントマネージャー|オフィスマネージャー|ブランドマネージャー',
  '프로덕트 매니저|프로젝트 매니저|계정 관리자|브랜드 매니저|오피스 매니저',
  '产品经理|產品經理|项目经理|專案經理|品牌经理|辦公室經理|办公室经理',
  'gerente de producto|gerente de cuenta|gerente de proyecto*|jefe* de proyecto*|office manager|community manager',
  'gerente de produto|gerente de contas|gerente de projetos|gestor* de produto|gestor* de projetos',
  'produktmanager*|projektmanager*|account manager*|office manager*|community manager*',
  'chef* de produit|chef* de projet|account manager*|office manager*|community manager*|responsable produit',
  'productmanager*|projectmanager*|accountmanager*|officemanager*',
  'urun yoneticisi|proje yoneticisi|ürün müdürü',
  'менеджер* продукта|менеджер* проектов|продакт менеджер*|проект менеджер*|бренд менеджер*',
  'menedzer* produktu|kierownik* projektu|menedzer* projektu',
  'manajer produk|manajer proyek|pengurus produk|pengurus projek|quan ly san pham|quan ly du an',
  'ผู้จัดการผลิตภัณฑ์|ผู้จัดการโครงการ|مدير منتج|مدير مشروع|مدير حساب',
])

type Rule = { level: Seniority; match: ReturnType<typeof compileTerms> }

const RULES: Rule[] = [
  {
    level: 'intern',
    match: compileTerms([
      'インターン|インターンシップ|実習生|研修生',
      '인턴|인턴십|실습생',
      '实习|實習生|实习生|见习|見習',
      'pasante*|becario*|practicante*|estagiario*|aprendiz*',
      'praktikant*|werkstudent*|azubi|auszubildende*',
      'stagiaire*|apprenti*|alternant*',
      'tirocinante*|stagista*|stagiaire*',
      'stagiair*|leerling*',
      'stajyer*|стажер*|практикант*|stazyst*|praktikant*',
      'magang|pelajar industri|thuc tap sinh|ฝึกงาน|متدرب|طالب تدريب',
    ]),
  },
  {
    level: 'executive',
    match: compileTerms([
      '取締役|執行役員|代表取締役|社長|副社長|常務|専務',
      '대표이사|전무|상무|사장|부사장|이사장',
      '董事长|董事長|总裁|總裁|副总裁|副總裁|总经理|總經理|首席',
      'consejero delegado|director general|presidente|vicepresidente ejecutivo',
      'diretor geral|presidente|vice presidente executivo',
      'geschaftsfuhrer*|vorstand*|vorstandsmitglied*',
      'directeur general|president directeur|dirigeant*',
      'amministratore delegato|direttore generale',
      'algemeen directeur|bestuurder*',
      'genel mudur|yonetim kurulu|генеральн* директор*|президент*|вице президент*',
      'prezes*|dyrektor generalny|direktur utama|giam doc dieu hanh|ซีอีโอ|ซีทีโอ|الرئيس التنفيذي|عضو مجلس الاداره',
    ]),
  },
  {
    level: 'director',
    match: compileTerms([
      '本部長|事業部長|部門長|統括',
      '본부장|사업부장|총괄',
      '总监|總監|事业部|部門長',
      'director*|directora*|head of',
      'diretor*|diretora*',
      'bereichsleiter*|abteilungsleiter*|direktor*',
      'directeur*|directrice*',
      'direttore*|direttrice*|hoofd *',
      'direktor*|mudur*',
      'директор*|руководитель направления|dyrektor*',
      'kepala divisi|giam doc|ผู้อำนวยการ|مدير عام',
    ]),
  },
  {
    level: 'principal',
    match: compileTerms(['プリンシパル|プリンシプル', '프린시펄', '首席工程师|首席工程師|principal', 'principale', 'ведущий архитектор']),
  },
  {
    level: 'staff',
    match: compileTerms(['スタッフエンジニア', '스태프 엔지니어', 'staff engineer', 'staff software']),
  },
  {
    level: 'manager',
    match: compileTerms([
      'マネージャー|マネージャ|管理職|課長|部長',
      '팀장|매니저|관리자|그룹장|파트장',
      '经理|主管|课长|課長|部长|部長',
      'jefe* de equipo|jefe* de area|responsable de equipo|gerente de equipo',
      'coordenador* de equipe|gerente de equipe|lider de equipe',
      'teamleiter*|gruppenleiter*|teamlead*',
      'manager d\'equipe|responsable d\'equipe|chef d\'equipe',
      'responsabile di team|capo squadra|teamleider*|teammanager*',
      'ekip lideri|takim lideri|mudur yardimcisi',
      'руководитель группы|тимлид*|менеджер команды|kierownik zespolu|kierownik dzialu',
      'ketua tim|truong nhom|หัวหน้าทีม|مدير فريق|رئيس قسم',
    ]),
  },
  {
    level: 'senior',
    match: compileTerms([
      'シニア|リード|主任|主査',
      '시니어|리드|수석',
      '资深|資深|高级|高級|主程',
      'senior*|sénior*|sr |lider*',
      'pleno senior|senior*',
      'senior*|erfahrene*',
      'confirme*|senior*',
      'senior*|esperto*',
      'senior*|gevorderd*',
      'kidemli*|uzman*',
      'старш*|ведущ*|seniorski*|starsz*',
      'senior|kanan|cap cao|ซีเนียร์|كبير',
    ]),
  },
  {
    level: 'junior',
    match: compileTerms([
      'ジュニア|新卒|第二新卒|未経験可',
      '주니어|신입|초급',
      '初级|初級|应届|應屆|校招',
      'junior*|júnior*|jr |recien graduad*|recien egresad*',
      'junior*|júnior*|recem formado*|estagiario efetivado',
      'junior*|berufseinsteiger*|einsteiger*',
      'junior*|debutant*',
      'junior*|neolaureat*|junior*',
      'junior*|starter*|beginnend*',
      'junior*|yeni mezun|stajyer sonrasi',
      'младш*|джуниор*|mlodsz*|mlody specjalista',
      'junior|pemula|moi ra truong|จูเนียร์|حديث التخرج|مبتدئ',
    ]),
  },
  {
    level: 'mid',
    match: compileTerms(['ミドル', '미들', '中级|中級', 'pleno', 'confirmé', 'medior*', 'orta seviye', 'средн* уровня']),
  },
]

/** Level words in the title, or null when it names none. */
export function multilingualSeniority(title: string): Seniority | null {
  const folded = foldTitle(title)
  for (const r of RULES) {
    if (!r.match(folded)) continue
    if (r.level === 'manager' && IC_MANAGER(folded)) continue
    return r.level
  }
  return null
}
