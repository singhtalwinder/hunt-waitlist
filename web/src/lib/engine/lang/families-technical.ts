import type { RoleFamily } from '../classify'

export interface FamilyRule {
  family: RoleFamily
  /** One pipe-separated list per language. See `compileTerms` for the syntax. */
  terms: string[]
}

/**
 * Titles whose English-looking words would send them to the wrong family, so they are decided before anything else:
 * physical security (guards are not cybersecurity), market and user research (not science), business developers
 * (not software developers), fitness instructors (not teachers), copywriters (not writers), pharma reps (not
 * clinicians), and French "chef de projet" (not a cook).
 */
export const EARLY_RULES: FamilyRule[] = [
  {
    family: 'other',
    terms: [
      'security guard*|security patrol|security attendant|guard supervisor|door supervisor|bouncer|bodyguard|close protection|loss prevention|protective services',
      '警備員|警備|保安|警備スタッフ|セキュリティガード|경비원|경비|보안요원|保安員|保安员|护卫|保镖|保鏢|警衛',
      'guardia de seguridad|vigilante*|escolta*|guardia jurado|seguranca patrimonial|vigia|vigilante de seguranca|porteiro*',
      'wachmann|wachdienst|sicherheitsdienst|sicherheitsmitarbeiter*|objektschutz|werkschutz|sicherheitsfachkraft|pfortner*|personenschutz',
      'agent de securite|agent de surveillance|gardien*|vigile|guardia giurata|addetto alla sicurezza|bewaker*|beveiliger*|beveiligingsmedewerker*',
      'guvenlik gorevlisi|guvenlik personeli|ozel guvenlik|охранник*|сотрудник охраны|ochroniarz*|pracownik ochrony|ochrona fizyczna',
      'satpam|petugas keamanan|pengawal keselamatan|pengawal keselamatan|nhan vien bao ve|bao ve|ยาม|เจ้าหน้าที่รักษาความปลอดภัย|พนักงานรักษาความปลอดภัย|حارس امن|حارس|رجل امن|موظف امن',
    ],
  },
]

/** A fixed list of regex-free "chef" guards: handled separately in `families.ts` because they need lookahead. */
export const CHEF_GUARD = /^chef (?:de |d'|du |vom )(?!cuisine|partie|rang|salle)/

export const EARLY_MARKETING: FamilyRule = {
  family: 'marketing',
  terms: [
    '市場調査|マーケットリサーチ|マーケティングリサーチ|コピーライター|시장 조사|시장조사|마케팅 리서치|카피라이터|市场调研|市場調查|市場調研|市场研究|市場研究|文案|文案策划|內容營運|内容运营|新媒体运营|新媒體營運|社群运营|社群營運',
    'investigador* de mercado*|investigacion de mercado*|redactor* publicitari*|redactor* de contenido|community manager|pesquisador* de mercado|pesquisa de mercado|redator* publicitario|redator* de marketing|redator* seo|redator* de conteudo|gestor* de trafego',
    'marktforscher*|marktforschung|marktanalyst*|texter*|etude* de marche|charge* d\'etudes marketing|redacteur* web|redacteur* seo|redacteur* publicitaire|concepteur redacteur|ricerca di mercato|marktonderzoek*|tekstschrijver*',
    'pazar arastirma*|reklam metin yazari|маркетингов* исследовани*|копирайтер*|контент менеджер*|badani* rynku|badani* marketingow*|riset pasar|penyelidikan pasaran|penulis iklan|nghien cuu thi truong|วิจัยตลาด|วิจัยการตลาด|คอนเทนต์|ابحاث السوق|بحوث التسويق|باحث سوق',
  ],
}

export const EARLY_DESIGN: FamilyRule = {
  family: 'design',
  terms: ['ユーザーリサーチ|ux리서치|ux 리서처|사용자 리서치|用户研究|用戶研究|使用者研究|investigador* ux|nutzerforschung|ux researcher'],
}

export const EARLY_RETAIL_FITNESS: FamilyRule = {
  family: 'retail_hospitality',
  terms: [
    'フィットネス|ヨガ|ピラティス|パーソナルトレーナー|ジムスタッフ|스포츠 강사|헬스 트레이너|피트니스|필라테스|요가|健身教练|健身教練|私人教练|瑜伽|瑜珈',
    'instructor* de (gimnasio|fitness|yoga|pilates|spinning)|entrenador* personal|monitor* de (gimnasio|fitness)|instrutor* de (academia|fitness|yoga|pilates)|personal trainer|fitnesstrainer*|fitness trainer|fitness-trainer',
    'coach sportif|educateur sportif|istruttore di (fitness|palestra|yoga|nuoto)|sportinstructeur*|fitness egitmeni|фитнес тренер*|персональный тренер|тренер тренажерного зала|instruktor fitness|trener personalny|jurulatih kecergasan|pelatih kebugaran|huan luyen vien gym|ครูสอนโยคะ|เทรนเนอร์|مدرب لياقه|مدرب شخصي',
  ],
}

export const EARLY_SALES: FamilyRule = {
  family: 'sales',
  terms: [
    '事業開発|ビジネスデベロップメント|사업개발|사업 개발|商务拓展|商務拓展|业务拓展|業務拓展|商务经理|商務經理|医薬情報担当者|医药代表|醫藥代表|제약 영업',
    'business developer*|geschaftsentwickl*|desarrollo de negocio*|desenvolvimento de negocios|developpement commercial|developpement des affaires|sviluppo commerciale|sviluppo business|zakelijke ontwikkeling|is gelistirme*|развити* бизнеса|менеджер по развитию|pengembangan bisnis|pembangunan perniagaan|pengembangan perniagaan|phat trien kinh doanh|พัฒนาธุรกิจ|تطوير الاعمال|تطوير اعمال',
    'visitador* medico*|informador* medico*|propagandista*|delegue* medical*|delegue* pharmaceutique|visiteur medical|informatore* (scientific|medic)*|medischer afgevaardigde|tibbi mumessil|medikal temsilci|медицинск* представител*|medpred|przedstawiciel* medyczn*|medical representative|trinh duoc vien|ผู้แทนยา|مندوب طبي|مندوب دعايه طبيه',
    'technico commercial*|ingenieur* d\'affaires|ingenieur* commercial*|ingenieur* technico commercial|attache commercial*|attache technico commercial|^commercial$|^commerciale$|^commercial (b2b|b2c|terrain|sedentaire|itinerant)$',
  ],
}

export const EARLY_OPERATIONS: FamilyRule = {
  family: 'operations',
  terms: ['営業事務|営業アシスタント|営業サポート|영업 지원|영업지원|销售助理|銷售助理|业务助理|業務助理'],
}

export const EARLY_ENGINEERING: FamilyRule = {
  family: 'engineering',
  terms: ['デバイスドライバ|ドライバ開発|ドライバーエンジニア|디바이스 드라이버|设备驱动|驱动开发|驅動開發|驅動程式'],
}

export const EARLY_TRADES: FamilyRule = {
  family: 'skilled_trades',
  terms: ['maestro de obra*|maestro mayor|maestro soldador|maestro panadero|carnicero*|carniceiro*|metzger*|fleischer*|boucher*|macellaio*|slager*|kasap|мясник*|rzeznik*|tukang daging'],
}

/** Software, data, ML, infrastructure and security: the families where English words dominate but local terms matter. */
export const TECHNICAL_RULES: FamilyRule[] = [
  {
    family: 'security',
    terms: [
      'セキュリティエンジニア|セキュリティアナリスト|セキュリティコンサルタント|セキュリティアーキテクト|情報セキュリティ|サイバーセキュリティ|脆弱性診断|ペネトレーションテスト|セキュリティオペレーション|ソック',
      '보안 엔지니어|정보보안|정보 보안|사이버 보안|사이버보안|침투 테스트|모의해킹|보안 관제|보안 분석가|보안 컨설턴트',
      '安全工程师|安全工程師|信息安全|資訊安全|资讯安全|网络安全|網路安全|網絡安全|渗透测试|滲透測試|安全运营|安全運營|安全分析|安全研究员|安全研究員|安全架构|安全架構|资安|資安',
      'ingeniero* de seguridad inform*|analista de seguridad inform*|seguridad inform*|ciberseguridad|seguridad de la informacion|analista de ciberseguridad|especialista en ciberseguridad|pentester*|analista soc',
      'engenheiro* de seguranca da informacao|analista de seguranca da informacao|seguranca da informacao|ciberseguranca|seguranca cibernetica|analista de ciberseguranca|especialista em ciberseguranca|pentester*',
      'it sicherheit*|it security|informationssicherheit*|cybersicherheit*|cyber sicherheit*|sicherheitsingenieur* it|penetrationstester*|informationssicherheitsbeauftragte*|ciso|isb',
      'ingenieur* securite|ingenieur* cybersecurite|cybersecurite|securite informatique|securite des systemes d\'information|analyste securite|analyste soc|pentesteur*|rssi',
      'sicurezza informatica|sicurezza delle informazioni|cybersecurity|ingegnere della sicurezza informatica|analista della sicurezza|beveiligingsspecialist*|beveiligingsanalist*|informatiebeveiliging*|security specialist*|cybersecurity specialist*',
      'bilgi guvenligi*|siber guvenlik*|bilgi guvenligi uzmani|guvenlik muhendisi|sizma testi|информационн* безопасност*|кибербезопасност*|специалист по иб|инженер по иб|аналитик иб|пентестер*|безопасност* информаци*',
      'bezpieczenstw* it|cyberbezpieczenstw*|bezpieczenstw* informacji|inzynier bezpieczenstwa it|analityk bezpieczenstwa|keamanan siber|keselamatan siber|keamanan informasi|keselamatan maklumat|bao mat thong tin|an ninh mang|an toan thong tin|chuyen vien bao mat',
      'ความปลอดภัยทางไซเบอร์|ความมั่นคงปลอดภัยไซเบอร์|ความมั่นคงปลอดภัยสารสนเทศ|ไซเบอร์ซีเคียวริตี้|นักวิเคราะห์ความปลอดภัย|امن المعلومات|الامن السيبراني|امن سيبراني|مهندس امن|محلل امن|اخصائي امن المعلومات|مختبر اختراق',
    ],
  },
  {
    family: 'ml_ai',
    terms: [
      '機械学習|深層学習|ディープラーニング|人工知能|aiエンジニア|ai開発|aiリサーチ|aiサイエンティスト|生成ai|自然言語処理|画像認識|コンピュータビジョン|mlエンジニア|mlops|強化学習|大規模言語モデル',
      '머신러닝|머신 러닝|딥러닝|딥 러닝|인공지능|ai 엔지니어|ai 연구|ai 개발|생성형 ai|자연어 처리|자연어처리|컴퓨터 비전|ml 엔지니어|강화학습|llm',
      '机器学习|機器學習|深度学习|深度學習|人工智能|人工智慧|算法工程师|演算法工程師|算法研究|演算法|自然语言处理|自然語言處理|计算机视觉|電腦視覺|計算機視覺|机器视觉|大模型|大语言模型|大語言模型|ai工程师|ai工程師|aigc|推荐算法|推薦演算法|强化学习',
      'aprendizaje automatico|inteligencia artificial|ingeniero* de ia|ingeniero* de ml|ingeniero* de machine learning|vision por computador*|vision artificial|vision computacional|procesamiento del lenguaje natural|investigador* en ia|cientifico* de ia',
      'aprendizado de maquina|aprendizagem de maquina|inteligencia artificial|engenheiro* de ia|engenheiro* de ml|visao computacional|processamento de linguagem natural|cientista de ia',
      'maschinelles lernen|kunstliche intelligenz|ki entwickler*|ki ingenieur*|ki experte*|ki spezialist*|ki forscher*|ki engineer*|ki wissenschaftler*|ml ingenieur*|computer vision ingenieur*',
      'apprentissage automatique|apprentissage profond|intelligence artificielle|ingenieur* (ia|ml)|ingenieur* en intelligence artificielle|vision par ordinateur|traitement automatique du langage|traitement du langage naturel|chercheur* en ia',
      'apprendimento automatico|intelligenza artificiale|ingegnere (ia|ml)|ingegnere dell\'intelligenza artificiale|visione artificiale|elaborazione del linguaggio naturale|kunstmatige intelligentie|machine leren|ai specialist*|ai ingenieur*',
      'makine ogrenmesi|makine ogrenimi|yapay zeka|derin ogrenme|dogal dil isleme|bilgisayarli goru|bilgisayarla gorme|машинн* обучени*|искусственн* интеллект*|нейронн* сет*|нейросет*|компьютерн* зрени*|обработк* естественного языка|ml инженер*|ml специалист*|специалист* по ии|инженер* по ии',
      'uczeni* maszynow*|sztuczn* inteligencj*|inzynier (ai|ml)|przetwarzani* jezyka naturalnego|wizja komputerowa|pembelajaran mesin|pembelajaran mendalam|kecerdasan buatan|visi komputer|penglihatan komputer|pemprosesan bahasa semula jadi|pemrosesan bahasa alami|jurutera ai|insinyur ai',
      'hoc may|hoc sau|tri tue nhan tao|ky su ai|xu ly ngon ngu tu nhien|thi giac may tinh|แมชชีนเลิร์นนิง|การเรียนรู้ของเครื่อง|ปัญญาประดิษฐ์|ดีปเลิร์นนิง|การเรียนรู้เชิงลึก|วิศวกรเอไอ|นักวิทยาศาสตร์เอไอ|تعلم الاله|تعلم الي|الذكاء الاصطناعي|ذكاء اصطناعي|رؤيه حاسوبيه|معالجه اللغات الطبيعيه|مهندس ذكاء اصطناعي',
    ],
  },
  {
    family: 'data',
    terms: [
      'データエンジニア|データサイエンティスト|データアナリスト|データ分析|データアーキテクト|アナリティクスエンジニア|データベースエンジニア|データベース管理|biエンジニア|統計|データ基盤',
      '데이터 엔지니어|데이터 사이언티스트|데이터 분석|데이터 애널리스트|데이터분석|데이터 아키텍트|데이터베이스 관리|dba|bi 엔지니어|통계',
      '数据工程师|數據工程師|資料工程師|数据分析|數據分析|資料分析|数据科学|數據科學|資料科學|数据开发|數據開發|数仓|數據倉儲|資料倉儲|数据架构|資料架構|数据库管理|資料庫管理|数据库工程师|bi工程师|統計師|统计师|数据挖掘|數據挖掘|商业智能|商業智慧',
      'ingeniero* de datos|cientifico* de datos|analista de datos|analista bi|analitica de datos|analista de inteligencia de negocio|arquitecto* de datos|administrador* de bases de datos|estadistico*|ciencia de datos|inteligencia de negocios',
      'engenheiro* de dados|cientista de dados|analista de dados|analista de bi|arquiteto* de dados|administrador* de banco de dados|estatistico*|ciencia de dados|inteligencia de negocios|analista de business intelligence',
      'dateningenieur*|data ingenieur*|datenanalyst*|datenanalytiker*|datenwissenschaftler*|datenarchitekt*|datenbankadministrator*|datenbankentwickler*|bi entwickler*|bi analyst*|statistiker*|data analyst*|data scientist*|dataanalist*|data analist*|datawetenschapper*|data wetenschapper*|databasebeheerder*|statisticus',
      'ingenieur* data|ingenieur* de donnees|analyste de donnees|analyste donnees|scientifique des donnees|data scientist*|architecte data|architecte de donnees|administrateur* de bases de donnees|statisticien*|analyste bi|consultant* bi',
      'ingegnere dei dati|analista dei dati|analista di dati|scienziato dei dati|architetto dei dati|amministratore di database|statistico*|analista bi|veri muhendisi|veri bilimci|veri analisti|veri analizi|veri mimari*|veritabani yoneticisi|veri tabani yoneticisi|veri bilimi|is zekasi|istatistikci*',
      'аналитик* данных|дата аналитик*|дата инженер*|инженер* данных|специалист* по данным|дата сайентист*|администратор* баз данных|аналитик* bi|bi аналитик*|статистик*|inzynier danych|analityk danych|analityk bi|architekt danych|administrator baz danych|statystyk*',
      'insinyur data|ilmuwan data|analis data|analisis data|analis bi|arsitek data|administrator basis data|statistisi|jurutera data|saintis data|penganalisis data|ky su du lieu|chuyen vien phan tich du lieu|phan tich du lieu|khoa hoc du lieu|kien truc su du lieu|quan tri co so du lieu',
      'วิศวกรข้อมูล|นักวิเคราะห์ข้อมูล|นักวิทยาศาสตร์ข้อมูล|การวิเคราะห์ข้อมูล|ผู้ดูแลฐานข้อมูล|สถาปนิกข้อมูล|ดาต้าไซเอนทิสต์|ดาต้าอนาลิสต์|ดาต้าเอนจิเนียร์|مهندس بيانات|محلل بيانات|عالم بيانات|علم البيانات|تحليل البيانات|مدير قواعد البيانات|مسؤول قواعد البيانات|ذكاء الاعمال|احصائي',
    ],
  },
  {
    family: 'infrastructure',
    terms: [
      'インフラエンジニア|ネットワークエンジニア|サーバーエンジニア|サーバエンジニア|クラウドエンジニア|システム管理者|システム運用|社内se|ヘルプデスク|サービスデスク|itサポート|運用監視|基盤エンジニア|プラットフォームエンジニア|情シス|情報システム担当',
      '인프라 엔지니어|인프라|네트워크 엔지니어|시스템 엔지니어|시스템 관리자|클라우드 엔지니어|데브옵스|서버 관리|it 지원|헬프데스크|시스템 운영|네트워크 관리|it 운영',
      '运维|運維|网络工程师|網路工程師|網絡工程師|系统管理员|系統管理員|云计算工程师|雲端工程師|云平台|雲端架構|基础设施|基礎設施|网络管理员|網路管理|it支持|it支援|桌面运维|網管|网管',
      'administrador* de sistemas|administrador* de redes|ingeniero* de infraestructura|ingeniero* de redes|ingeniero* cloud|ingeniero* de la nube|soporte it|soporte tic|soporte informatico|mesa de ayuda|tecnico* informatico*|tecnico* de sistemas|sysadmin|infraestructura',
      'administrador* de sistemas|administrador* de redes|engenheiro* de infraestrutura|engenheiro* de redes|analista de infraestrutura|analista de redes|suporte ti|suporte de ti|suporte tecnico de ti|tecnico* de informatica|tecnico* de ti|analista de ti|engenheiro* cloud|engenheiro* de nuvem',
      'systemadministrator*|systemadministration|netzwerkadministrator*|netzwerkingenieur*|netzwerktechniker*|netzwerkexperte*|it administrator*|it support|systemingenieur*|systemtechniker*|cloud ingenieur*|helpdesk|it techniker*|it betreuer*|serveradministrator*|fachinformatiker* fur systemintegration|fachinformatiker* systemintegration|systemintegrator*',
      'administrateur* systeme*|administrateur* reseau*|ingenieur* systeme*|ingenieur* reseau*|ingenieur* infrastructure|ingenieur* cloud|ingenieur* devops|technicien* informatique|technicien* support|support informatique|support it|support utilisateur*|helpdesk',
      'amministratore di sistema|amministratore di sistemi|sistemista*|ingegnere di rete|tecnico informatico|supporto it|supporto informatico|ingegnere cloud|ingegnere dell\'infrastruttura|tecnico di rete|systeembeheerder*|netwerkbeheerder*|netwerkengineer*|infrastructuur|ict beheerder*|it beheerder*|applicatiebeheerder*|1e lijns support|2e lijns support|ict support',
      'sistem yoneticisi|sistem muhendisi|sistem uzmani|ag muhendisi|ag yoneticisi|ag uzmani|bilgi islem|altyapi|bulut muhendisi|системн* администратор*|системн* инженер*|сетев* инженер*|сетев* администратор*|администратор* серверов|девопс|инженер* it|it инженер*|ит инженер*|it специалист*|ит специалист*',
      'administrator* systemow|administrator* sieci|administrator* it|administrator* serwerow|inzynier sieci|inzynier systemow|inzynier infrastruktury|specjalist* it|wsparcie it|technik it|informatyk*|administrator sistem|administrator jaringan|insinyur jaringan|teknisi jaringan|insinyur infrastruktur|insinyur cloud|teknisi it|pentadbir sistem|pentadbir rangkaian|jurutera rangkaian|jurutera infrastruktur|sokongan it',
      'ky su ha tang|ky su mang|quan tri he thong|quan tri vien he thong|quan tri mang|nhan vien it|ho tro it|ky thuat vien it|ky su cloud|ky su he thong|วิศวกรเครือข่าย|ผู้ดูแลระบบ|ไอทีซัพพอร์ต|เจ้าหน้าที่ไอที|เน็ตเวิร์ก|เดฟออปส์|โครงสร้างพื้นฐาน|ช่างคอมพิวเตอร์|مهندس شبكات|مدير شبكات|مسؤول نظم|مدير نظم|ادارة الانظمة|دعم تقنيه المعلومات|دعم فني تقنيه المعلومات|مهندس بنيه تحتيه|مهندس سحابه|اخصائي تقنيه المعلومات|موظف تقنيه المعلومات|فني تقنيه المعلومات',
    ],
  },
  {
    family: 'sales',
    terms: [
      'セールスエンジニア|プリセールス|ソリューションアーキテクト|세일즈 엔지니어|프리세일즈|售前|解决方案工程师|解決方案工程師|解决方案架构师|解決方案架構師|解决方案顾问',
      'ingeniero* preventa|preventa|pre venta|avant vente|ingenieur* avant vente|vorvertrieb|vertriebsingenieur*|technischer vertrieb|pre vendas|pre-vendas|пресейл*|satis oncesi',
    ],
  },
  {
    family: 'customer',
    terms: [
      'カスタマーサポート|カスタマーサクセス|コールセンター|コンタクトセンター|テクニカルサポート|サポートエンジニア|カスタマーサービス|カスタマーエクスペリエンス|問い合わせ対応|お客様対応|カスタマーケア',
      '고객 지원|고객지원|고객 서비스|고객 성공|고객센터|콜센터|cs 상담|기술 지원|고객 상담|상담원|고객경험|고객 경험',
      '客服|客户服务|客戶服務|客户支持|客戶支援|客户成功|客戶成功|呼叫中心|技术支持|技術支援|售后|售後|客户体验|客戶體驗|电话客服',
      'atencion al cliente|servicio al cliente|soporte al cliente|exito del cliente|experiencia del cliente|call center|centro de contacto|soporte tecnico|agente de soporte|teleoperador*|atencion al usuario|atendimento ao cliente|servico ao cliente|suporte ao cliente|sucesso do cliente|experiencia do cliente|central de atendimento|suporte tecnico|analista de suporte',
      'kundenservice|kundensupport|kundendienst|kundenbetreuung|kundenerfolg|callcenter|call center|servicecenter|technischer support|technischer kundendienst|supportmitarbeiter*|support mitarbeiter*|servicemitarbeiter*',
      'service client|relation client|support client|customer care|centre d\'appels|centre de contact|teleconseiller*|support technique|assistance technique|hotline|reussite client|succes client|experience client|conseiller* client*',
      'assistenza clienti|servizio clienti|supporto clienti|assistenza tecnica|successo del cliente|klantenservice|klantenondersteuning|klantcontact|musteri hizmetleri|musteri temsilcisi|musteri destek|musteri deneyimi|musteri iliskileri|cagri merkezi|teknik destek|musteri basarisi',
      'поддержк* клиент*|служб* поддержки|клиентск* сервис*|клиентск* поддержк*|оператор* колл|колл центр*|контакт центр*|специалист* техподдержки|техническ* поддержк*|obsluga klienta|biuro obslugi klienta|wsparcie klienta|wsparcie techniczne|centrum kontaktu|infolini*|konsultant* call center',
      'layanan pelanggan|dukungan pelanggan|pelayanan pelanggan|perkhidmatan pelanggan|khidmat pelanggan|sokongan pelanggan|pusat panggilan|kejayaan pelanggan|cham soc khach hang|dich vu khach hang|ho tro khach hang|tong dai|cskh',
      'ฝ่ายบริการลูกค้า|บริการลูกค้า|ดูแลลูกค้า|ลูกค้าสัมพันธ์|คอลเซ็นเตอร์|ซัพพอร์ตลูกค้า|ฝ่ายสนับสนุนลูกค้า|ความสำเร็จของลูกค้า|خدمه العملاء|دعم العملاء|نجاح العملاء|مركز الاتصال|مركز اتصال|تجربه العملاء|ممثل خدمه',
    ],
  },
  {
    family: 'product',
    terms: [
      'プロダクトマネージャー|プロダクトマネージャ|プロダクトオーナー|プロジェクトマネージャー|プロジェクトマネージャ|プロジェクトマネジメント|プログラムマネージャー|プロダクトマネジメント|pdm|プロダクト責任者',
      '프로덕트 매니저|프로덕트 오너|제품 관리자|서비스 기획|서비스기획|프로젝트 매니저|프로젝트 관리|프로덕트 디렉터',
      '产品经理|產品經理|产品负责人|產品負責人|产品总监|產品總監|项目经理|專案經理|项目管理|專案管理|产品策划|產品企劃|技术项目经理|產品專員',
      'gerente de producto|responsable de producto|director* de producto|dueno del producto|duena del producto|gerente de proyecto*|jefe* de proyecto*|director* de proyectos|gerente de produto|gestor* de produto|dono do produto|gerente de projetos|gestor* de projetos|coordenador* de projetos|analista de produto|lider de produto',
      'produktmanager*|produktverantwortlich*|produktinhaber*|projektmanager*|projektleiter*|technische* projektleiter*|programmmanager*|chef* de produit|responsable produit|directeur* produit|gestionnaire de produit|chef* de projet (digital|web|it|informatique|technique|si|erp|data|moa|moe|transformation)',
      'responsabile di prodotto|responsabile prodotto|capo progetto|capoprogetto|responsabile di progetto|productmanager*|product eigenaar|projectmanager*|projectleider*|programmamanager*|urun yoneticisi|urun muduru|urun sahibi|proje yoneticisi|proje muduru|program yoneticisi|proje lideri',
      'менеджер* продукта|менеджер* по продукту|продакт менеджер*|продукт менеджер*|продуктов* менеджер*|владел* продукта|менеджер* проектов|руководитель проектов|проект менеджер*|проектн* менеджер*|руководитель проекта|директор по продукту|menedzer* produktu|kierownik* produktu|wlasciciel produktu|menedzer* projektu|kierownik* projektu',
      'manajer produk|manajer proyek|manajer program|pemilik produk|pengurus produk|pengurus projek|pengurus program|pengurusan produk|quan ly san pham|quan ly du an|truong phong san pham|giam doc san pham|ผู้จัดการผลิตภัณฑ์|โปรดักต์แมเนเจอร์|โปรดักต์โอเนอร์|ผู้จัดการโครงการ|โปรเจกต์แมเนเจอร์|เจ้าของผลิตภัณฑ์|مدير منتج|مدير المنتج|مدير منتجات|مدير مشروع|مدير مشاريع|مدير المشاريع|مالك المنتج',
    ],
  },
]
