import type { RoleFamily } from '@/lib/engine/classify'

export interface RoleGuide {
  slug: string
  family: RoleFamily
  /** Used in headings: "{name} jobs". */
  name: string
  seoTitle: string
  description: string
  intro: string
  lookFor: string[]
  sameTitle: { heading: string; intro: string; items: { label: string; text: string }[] }
  fitSignals: string[]
  mismatches: string[]
  faqs: { question: string; answer: string }[]
  relatedPosts: string[]
}

export const ROLE_GUIDES: RoleGuide[] = [
  {
    slug: 'software-engineer',
    family: 'engineering',
    name: 'Software engineer',
    seoTitle: 'Software Engineer Jobs You Actually Fit',
    description:
      'Find software engineer jobs matched to your stack and level, pulled straight from company career pages. See what hiring teams look for and where to apply early.',
    intro:
      'Software engineering is the largest category on most career pages, which also makes it the noisiest. A frontend role and a distributed-systems role can share a title and have almost nothing in common. Hunt matches you on your actual stack, level and domain, not on the word "engineer".',
    lookFor: [
      'Hands-on experience with the stack the team actually uses, shown in shipped work rather than a skills list.',
      'The right level: scope of ownership, system size and how independently you worked.',
      'Evidence of impact, such as performance gains, reliability, or product outcomes tied to your code.',
      'Domain context when it matters, for example payments, healthcare or developer tools.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: 'Recruiters hiring a "Software Engineer" are almost never hiring a generalist.',
      items: [
        { label: 'Product engineer at a startup', text: 'Broad ownership, shipping features end to end, comfortable with ambiguity.' },
        { label: 'Backend engineer on a platform team', text: 'Services, data models, scale and reliability; fewer user-facing decisions.' },
        { label: 'Frontend engineer on a design system', text: 'Component quality, accessibility and collaboration with designers.' },
      ],
    },
    fitSignals: [
      'You can name the languages and frameworks in the posting and point to work using them.',
      'Your most recent role is at a similar level and scale to what the team describes.',
      'You have shipped something comparable to the problem the team is hiring for.',
      'You can explain any missing tool as a close cousin of something you already use.',
    ],
    mismatches: [
      'Applying to senior or staff roles on the strength of years rather than scope.',
      'Treating "full stack" and "backend" as interchangeable when the posting leans one way.',
      'Applying to many engineering roles at the same company instead of the best one or two.',
    ],
    faqs: [
      {
        question: 'How do I find software engineer jobs that are not on LinkedIn?',
        answer:
          'Most tech companies publish engineering roles on their own career page or applicant tracking system first. Hunt monitors those sources directly and matches new roles to your resume, so you see many jobs before or without a LinkedIn listing.',
      },
      {
        question: 'Should I apply if I do not know every technology listed?',
        answer:
          'Usually yes, if you match the core stack and the level. Postings are wish lists. Skip the role if the central language or domain is missing, not because of one nice-to-have.',
      },
      {
        question: 'How many engineering jobs should I apply to per week?',
        answer:
          'Let fit set the number. A handful of well-matched, early applications beats dozens of generic ones, and it keeps you from looking like you apply to everything.',
      },
    ],
    relatedPosts: ['how-to-check-job-fit-before-applying', 'how-early-should-you-apply-to-a-job', 'find-jobs-not-on-linkedin'],
  },
  {
    slug: 'data-analytics',
    family: 'data',
    name: 'Data and analytics',
    seoTitle: 'Data Analyst and Data Scientist Jobs',
    description:
      'Find data analyst, data scientist and analytics engineering jobs matched to your skills, straight from company career pages. See what teams look for and apply early.',
    intro:
      'Data roles sound alike and work very differently: one team wants a dashboard builder, another wants experiments and causal inference, another wants pipelines. Hunt reads your background and matches you to the kind of data work you have actually done.',
    lookFor: [
      'Comfort with the core tools: SQL above all, plus the warehouse, BI and modeling tools the team uses.',
      'Business judgment: turning an ambiguous question into an analysis that changes a decision.',
      'Evidence of scale and rigor, such as experiment design, metric definitions and data quality ownership.',
      'Clear communication to non-technical stakeholders.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: '"Data" covers at least three distinct careers.',
      items: [
        { label: 'Data analyst', text: 'Reporting, dashboards and answering business questions with SQL and BI tools.' },
        { label: 'Data scientist', text: 'Experimentation, statistics and modeling to inform product and growth decisions.' },
        { label: 'Analytics or data engineer', text: 'Pipelines, warehouses and data models that other people rely on.' },
      ],
    },
    fitSignals: [
      'You have owned a metric or analysis that led to a concrete decision.',
      'You can show the same tools in your work that the posting lists.',
      'Your domain experience, such as marketplaces, payments or healthcare, matches the team.',
      'You can describe the data size, stack and stakeholders you worked with.',
    ],
    mismatches: [
      'Applying to data engineering roles from an analyst background, or the reverse.',
      'Listing every tool instead of showing the two or three that mattered.',
      'Applying to science roles without experimentation or modeling evidence.',
    ],
    faqs: [
      {
        question: 'Is a data analyst role different from a data scientist role?',
        answer:
          'Yes. Analysts focus on reporting and business questions, scientists on experimentation and modeling, and data engineers on pipelines. Companies use the titles loosely, so read the responsibilities rather than the title.',
      },
      {
        question: 'How do I know which data jobs I fit?',
        answer:
          'Compare the core responsibilities with specific work you have done. Hunt does this for you by reading your resume and matching new roles on level, domain and skills.',
      },
      {
        question: 'Do data jobs require a master degree?',
        answer:
          'Requirements vary widely. Many analyst and analytics engineering roles care more about demonstrated skills than credentials, while research-heavy science roles more often ask for advanced degrees.',
      },
    ],
    relatedPosts: ['how-to-check-job-fit-before-applying', 'how-to-tailor-your-resume-to-a-job-description', 'what-recruiters-look-for-in-a-resume'],
  },
  {
    slug: 'machine-learning-ai',
    family: 'ml_ai',
    name: 'Machine learning and AI',
    seoTitle: 'Machine Learning and AI Jobs You Fit',
    description:
      'Find machine learning, AI and applied scientist jobs matched to your experience, from company career pages. See what teams look for and apply early.',
    intro:
      'Machine learning hiring splits into research, applied modeling and building products on top of large models. They need different evidence. Hunt matches on what you have shipped, not on how many AI keywords appear on your resume.',
    lookFor: [
      'Models you have taken from idea to production, not only notebooks.',
      'Fluency with the stack: Python, a deep learning framework, and the infrastructure around training and serving.',
      'Evaluation discipline: how you measured quality and what you did when it failed.',
      'For LLM work, practical experience with retrieval, prompting, evaluation and cost or latency tradeoffs.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: '"AI engineer" and "ML engineer" can point in very different directions.',
      items: [
        { label: 'Research scientist', text: 'Novel methods and papers; usually expects a strong research record.' },
        { label: 'Applied ML engineer', text: 'Building and deploying models for a product problem with real constraints.' },
        { label: 'AI product engineer', text: 'Shipping features on top of existing models, with evaluation and guardrails.' },
      ],
    },
    fitSignals: [
      'You can describe a model you shipped, how you evaluated it and what happened next.',
      'The data type matches: text, images, tabular, time series or ranking.',
      'Your production experience matches the role, whether training, serving or both.',
      'Your level of research versus engineering lines up with the team.',
    ],
    mismatches: [
      'Applying to research roles without publications or equivalent depth.',
      'Leading with course projects for roles that ask for production experience.',
      'Calling any API integration "AI experience" when the team wants modeling depth.',
    ],
    faqs: [
      {
        question: 'What is the difference between an ML engineer and a data scientist?',
        answer:
          'ML engineers focus on building and deploying models in production. Data scientists more often focus on analysis, experimentation and modeling for decisions. Many companies blur the line, so check the responsibilities.',
      },
      {
        question: 'Do I need a PhD for an AI job?',
        answer:
          'Research roles often expect one. Applied and product-focused AI roles usually weigh shipped work and engineering skill more heavily.',
      },
      {
        question: 'How do I find AI jobs early?',
        answer:
          'Watch company career pages directly and apply in the first days. Hunt monitors them and aims to alert you as soon as a matching role is listed.',
      },
    ],
    relatedPosts: ['how-early-should-you-apply-to-a-job', 'how-to-check-job-fit-before-applying', 'find-jobs-not-on-linkedin'],
  },
  {
    slug: 'devops-sre',
    family: 'infrastructure',
    name: 'DevOps, SRE and infrastructure',
    seoTitle: 'DevOps, SRE and Platform Engineer Jobs',
    description:
      'Find DevOps, SRE, platform and cloud infrastructure jobs matched to your stack and scale, from company career pages. See what hiring teams look for.',
    intro:
      'Infrastructure titles overlap heavily: DevOps, SRE, platform and cloud engineer often describe different mixes of the same work. Hunt matches on the systems you have run, not on the title on the posting.',
    lookFor: [
      'Experience running production systems at a scale similar to the team, including incidents and on-call.',
      'The right cloud and tooling: AWS, GCP or Azure, Kubernetes, Terraform and CI/CD.',
      'Reliability thinking: monitoring, SLOs, capacity planning and postmortems.',
      'Automation that removed toil or made deploys safer and faster.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: 'The label tells you less than the first bullet of the responsibilities.',
      items: [
        { label: 'DevOps engineer', text: 'Build and deploy pipelines, environments and tooling for product teams.' },
        { label: 'Site reliability engineer', text: 'Own uptime, performance and incident response for critical services.' },
        { label: 'Platform engineer', text: 'Build internal platforms so other engineers can ship without friction.' },
      ],
    },
    fitSignals: [
      'You have run the same cloud and orchestration stack in production.',
      'You can describe an incident you handled and what changed afterward.',
      'Your scale, in services or traffic, is similar to what the team describes.',
      'You have automated something that measurably reduced toil.',
    ],
    mismatches: [
      'Applying to SRE roles with no on-call or incident experience.',
      'Assuming "DevOps" means the same thing everywhere.',
      'Listing every tool in the ecosystem instead of the few you know deeply.',
    ],
    faqs: [
      {
        question: 'Is SRE different from DevOps?',
        answer:
          'They overlap. SRE tends to emphasize reliability targets and incident response, while DevOps emphasizes delivery pipelines and automation. Companies use the terms loosely, so read the responsibilities.',
      },
      {
        question: 'What do hiring teams want to see for infrastructure roles?',
        answer:
          'Production experience at a comparable scale, a matching cloud stack, and examples of reliability or automation work with measurable results.',
      },
      {
        question: 'Are infrastructure jobs often remote?',
        answer:
          'Many are, but it varies by company and region. Filter by your location and workplace preference when you review matches.',
      },
    ],
    relatedPosts: ['how-to-check-job-fit-before-applying', 'does-ats-reject-your-resume', 'how-early-should-you-apply-to-a-job'],
  },
  {
    slug: 'security',
    family: 'security',
    name: 'Security',
    seoTitle: 'Security Engineer and Analyst Jobs',
    description:
      'Find security engineer, application security and analyst jobs matched to your experience, straight from company career pages. See what hiring teams look for.',
    intro:
      'Security is a family of very different jobs: offensive testing, application security, detection and response, cloud security and governance. Hunt matches you to the part of security you have actually worked in.',
    lookFor: [
      'Hands-on experience in the specific discipline, not general security awareness.',
      'Practical skills: threat modeling, vulnerability management, detection engineering or incident response.',
      'Familiarity with the environment: cloud platforms, identity, networks or application stacks.',
      'Ability to work with engineers and explain risk in business terms.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: '"Security engineer" can mean several unrelated roles.',
      items: [
        { label: 'Application security', text: 'Working with developers on secure design, code review and vulnerability fixes.' },
        { label: 'Detection and response', text: 'Monitoring, investigating and responding to threats and incidents.' },
        { label: 'Cloud or infrastructure security', text: 'Hardening cloud environments, identity and network controls.' },
      ],
    },
    fitSignals: [
      'You have done the core activity, such as pen tests, triage or secure code review.',
      'Your tooling experience matches the stack the team lists.',
      'You can describe a real finding or incident and the outcome.',
      'You hold any certification the posting treats as required, not just preferred.',
    ],
    mismatches: [
      'Applying to offensive roles with only defensive experience, or the reverse.',
      'Relying on certifications without work to show.',
      'Overlooking clearance, location or compliance requirements.',
    ],
    faqs: [
      {
        question: 'Do I need certifications for security jobs?',
        answer:
          'Some roles list them as required, particularly in regulated settings. Many tech companies weigh hands-on experience more heavily. Check whether the posting marks them as required or preferred.',
      },
      {
        question: 'How do I switch from engineering to security?',
        answer:
          'Application security is the most common bridge, since your engineering background is directly useful. Show security-relevant work you have already done.',
      },
      {
        question: 'Where can I find security jobs early?',
        answer:
          'On company career pages and ATS boards, often before job boards. Hunt monitors them and matches new roles to your resume.',
      },
    ],
    relatedPosts: ['how-to-check-job-fit-before-applying', 'what-recruiters-look-for-in-a-resume', 'how-to-spot-ghost-jobs'],
  },
  {
    slug: 'product-manager',
    family: 'product',
    name: 'Product manager',
    seoTitle: 'Product Manager Jobs You Actually Fit',
    description:
      'Find product manager and program manager jobs matched to your domain and level, from company career pages. See what hiring teams look for and apply early.',
    intro:
      'Product management is hired on context. A PM at a consumer app, a B2B platform and a payments company do different work, and recruiters know it. Hunt matches on the domain and stage you have worked in, not just the title.',
    lookFor: [
      'A record of shipped products with clear outcomes, not only roadmaps and documents.',
      'Domain context that matches: consumer, B2B, marketplace, payments, infrastructure or data.',
      'Evidence of working with engineering and design, and of making hard tradeoffs.',
      'Level-appropriate scope, from owning a feature to owning a product line or a portfolio.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: 'Product managers are rarely interchangeable across domains.',
      items: [
        { label: 'Consumer PM', text: 'Growth, retention and experimentation on high-volume user experiences.' },
        { label: 'B2B or platform PM', text: 'Customer discovery, integrations, enterprise needs and long sales cycles.' },
        { label: 'Technical PM', text: 'Deep partnership with engineering on APIs, infrastructure and developer tools.' },
      ],
    },
    fitSignals: [
      'You have owned a product or area similar in domain and stage.',
      'You can quantify the outcome of something you shipped.',
      'Your seniority matches: individual product ownership versus leading other PMs.',
      'You know the customer and the market the role serves.',
    ],
    mismatches: [
      'Applying across consumer, B2B and platform roles as if they were the same job.',
      'Leading with process and frameworks instead of outcomes.',
      'Applying to senior or group PM roles without comparable scope.',
    ],
    faqs: [
      {
        question: 'How do I get a product manager job?',
        answer:
          'Show shipped outcomes in a relevant domain, apply early to roles that match your context, and make the match obvious on your resume. Selective, early applications work better than volume.',
      },
      {
        question: 'Is a product owner the same as a product manager?',
        answer:
          'The titles overlap. Product owner is more common in delivery-focused teams and often has a narrower remit. Read the responsibilities to compare.',
      },
      {
        question: 'Are PM roles competitive?',
        answer:
          'Often, because each opening attracts many applicants. That makes timing and fit especially important, so applying in the first days to well-matched roles matters.',
      },
    ],
    relatedPosts: ['what-recruiters-look-for-in-a-resume', 'how-to-tailor-your-resume-to-a-job-description', 'why-linkedin-cant-find-you-jobs'],
  },
  {
    slug: 'product-designer',
    family: 'design',
    name: 'Design and UX',
    seoTitle: 'Product Designer and UX Jobs You Fit',
    description:
      'Find product designer, UX and UI jobs matched to your portfolio and level, from company career pages. See what hiring teams look for and apply early.',
    intro:
      'Design hiring is portfolio-led, and portfolios are read for relevance. A strong consumer portfolio does not automatically land an enterprise tools role. Hunt matches you on the kind of design problems you have solved.',
    lookFor: [
      'A portfolio that shows process and outcomes, not only finished screens.',
      'Relevant problem types: complex workflows, consumer growth, design systems or mobile.',
      'Collaboration with product and engineering, and how you handled constraints.',
      'Craft appropriate to the level: interaction detail, systems thinking and strategy.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: '"Product designer" covers several distinct practices.',
      items: [
        { label: 'Product designer', text: 'End-to-end design of features, from problem framing to shipped interface.' },
        { label: 'UX researcher', text: 'Studies that shape what gets built; interviews, testing and synthesis.' },
        { label: 'Design systems or brand designer', text: 'Component libraries and visual identity at scale.' },
      ],
    },
    fitSignals: [
      'Your portfolio includes problems similar to the product you are applying to.',
      'You can talk through decisions and tradeoffs, not just visuals.',
      'Your tools and handoff style match the team.',
      'Your scope matches the level, from feature owner to design lead.',
    ],
    mismatches: [
      'Sending the same portfolio to every role regardless of domain.',
      'Applying to research roles with only visual design work.',
      'Showing outputs without the problem, constraints and results.',
    ],
    faqs: [
      {
        question: 'Do designers need to tailor their portfolio?',
        answer:
          'Yes. Lead with the case studies closest to the role. A short, relevant selection reads better than a complete archive.',
      },
      {
        question: 'How do I find product design jobs early?',
        answer:
          'Company career pages often list roles before job boards. Hunt monitors them and aims to alert you to new design roles that fit.',
      },
      {
        question: 'What is the difference between UX and UI design jobs?',
        answer:
          'UX focuses on the flow and experience, UI on the visual and interaction details. Many product design roles combine both.',
      },
    ],
    relatedPosts: ['what-recruiters-look-for-in-a-resume', 'how-to-tailor-your-resume-to-a-job-description', 'does-applying-to-more-jobs-help'],
  },
  {
    slug: 'sales',
    family: 'sales',
    name: 'Sales and solutions',
    seoTitle: 'Tech Sales, SDR and Solutions Jobs',
    description:
      'Find account executive, SDR and solutions engineer jobs at tech companies, matched to your segment and quota history. See what hiring teams look for.',
    intro:
      'Sales hiring is built on pattern matching: segment, deal size, sales cycle and product type. An enterprise AE and an SMB AE are different hires. Hunt matches you on the motion you have actually run.',
    lookFor: [
      'A verifiable record against quota, with the segment and deal size stated.',
      'Experience in a similar sales motion: inbound, outbound, enterprise, mid-market or product-led.',
      'Familiarity with the product category and the buyer.',
      'For solutions and sales engineering, technical depth and demo credibility.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: 'Two "Account Executive" roles can be unrecognizable to each other.',
      items: [
        { label: 'SMB or transactional AE', text: 'High volume, short cycles, speed and consistency.' },
        { label: 'Enterprise AE', text: 'Long cycles, multiple stakeholders and complex procurement.' },
        { label: 'Solutions or sales engineer', text: 'Technical discovery and demos that help close deals.' },
      ],
    },
    fitSignals: [
      'You can state quota attainment, deal size and cycle length.',
      'You have sold into a similar buyer and product category.',
      'Your territory or segment matches the role.',
      'You can describe how you generate and progress pipeline.',
    ],
    mismatches: [
      'Applying to enterprise roles with only transactional experience.',
      'Leaving out numbers: quota, attainment and deal sizes.',
      'Ignoring the product category and its buyer.',
    ],
    faqs: [
      {
        question: 'What do tech sales hiring managers care about most?',
        answer:
          'Verified results against quota in a comparable segment and sales motion. Be specific about deal size, cycle and territory.',
      },
      {
        question: 'Can I move from SDR to account executive?',
        answer:
          'Often yes, especially within the same company. Externally, show pipeline results and close experience that map to the role.',
      },
      {
        question: 'How do I find sales jobs before they fill?',
        answer:
          'Sales roles fill quickly. Apply early on the company career page, or use Hunt to be alerted when a matching role is listed.',
      },
    ],
    relatedPosts: ['how-early-should-you-apply-to-a-job', 'how-to-follow-up-on-a-job-application', 'does-applying-to-more-jobs-help'],
  },
  {
    slug: 'marketing',
    family: 'marketing',
    name: 'Marketing',
    seoTitle: 'Tech Marketing Jobs You Actually Fit',
    description:
      'Find growth, product marketing, content and brand jobs at tech companies, matched to your channels and results. See what hiring teams look for.',
    intro:
      'Marketing is a collection of specialities hired on proof of results. Performance marketing, product marketing and content are different skills. Hunt matches you on the channels and outcomes you have owned.',
    lookFor: [
      'Results you can attribute to your work: pipeline, signups, retention or revenue.',
      'Channel and tool fluency that matches the role.',
      'Understanding of the audience: developers, enterprise buyers or consumers.',
      'Writing and positioning quality, shown in real examples.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: '"Marketing manager" hides very different work.',
      items: [
        { label: 'Growth or performance marketer', text: 'Paid and lifecycle channels, experiments and funnel metrics.' },
        { label: 'Product marketer', text: 'Positioning, launches and sales enablement.' },
        { label: 'Content or brand marketer', text: 'Storytelling, editorial and brand voice at scale.' },
      ],
    },
    fitSignals: [
      'You can point to a campaign or program with measurable outcomes.',
      'Your experience matches the audience and the stage of the company.',
      'You have used the tools and channels the posting names.',
      'Your work samples are relevant to the role.',
    ],
    mismatches: [
      'Applying to growth roles with only brand experience, or the reverse.',
      'Describing activities rather than outcomes.',
      'Overlooking whether the audience is B2B, B2C or developers.',
    ],
    faqs: [
      {
        question: 'What do marketing hiring managers look for?',
        answer:
          'Proof of results in a similar channel or audience, relevant work samples and clear thinking about who the product is for.',
      },
      {
        question: 'Is it hard to switch marketing specialities?',
        answer:
          'Moving between adjacent areas, such as content to product marketing, is common. Show transferable results and the bridge in one sentence.',
      },
      {
        question: 'Where do tech marketing jobs appear first?',
        answer:
          'On company career pages and ATS boards. Hunt monitors those sources and matches new roles to your resume.',
      },
    ],
    relatedPosts: ['what-recruiters-look-for-in-a-resume', 'how-to-tailor-your-resume-to-a-job-description', 'why-no-response-to-job-applications'],
  },
  {
    slug: 'customer-success',
    family: 'customer',
    name: 'Customer success and support',
    seoTitle: 'Customer Success and Support Jobs',
    description:
      'Find customer success, support engineer and implementation jobs at tech companies, matched to your experience and product type. See what teams look for.',
    intro:
      'Customer-facing roles are hired on product and customer context: a support engineer for a developer API and a CSM for enterprise software need different strengths. Hunt matches on the kind of customers and products you have worked with.',
    lookFor: [
      'Experience with a comparable customer type: technical users, enterprise accounts or consumers.',
      'Retention, expansion or satisfaction outcomes you owned.',
      'Technical depth where required, such as debugging, APIs or integrations.',
      'Process and tooling experience, including ticketing and CRM systems.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: 'Customer roles span support, success and implementation.',
      items: [
        { label: 'Support engineer', text: 'Technical troubleshooting and escalation for complex products.' },
        { label: 'Customer success manager', text: 'Onboarding, adoption, renewals and expansion for accounts.' },
        { label: 'Implementation consultant', text: 'Configuring and rolling out the product for new customers.' },
      ],
    },
    fitSignals: [
      'You have managed accounts or ticket volumes similar to the role.',
      'You can share retention, resolution or satisfaction results.',
      'Your technical depth matches the product.',
      'You have used similar customer tools and workflows.',
    ],
    mismatches: [
      'Applying to technical support roles without troubleshooting experience.',
      'Describing duties without outcomes.',
      'Ignoring whether the role is reactive support or proactive account management.',
    ],
    faqs: [
      {
        question: 'What is the difference between customer success and customer support?',
        answer:
          'Support helps customers resolve problems, usually reactively. Customer success works with accounts proactively to drive adoption, retention and growth.',
      },
      {
        question: 'Do customer success roles need technical skills?',
        answer:
          'It depends on the product. For developer and infrastructure products, technical depth matters a lot. For business software it is usually less central.',
      },
      {
        question: 'How do I stand out for customer roles?',
        answer:
          'Share concrete outcomes such as retention rates, resolution times or expansions you owned, in a comparable customer setting.',
      },
    ],
    relatedPosts: ['what-recruiters-look-for-in-a-resume', 'how-to-tailor-your-resume-to-a-job-description', 'how-to-follow-up-on-a-job-application'],
  },
  {
    slug: 'operations',
    family: 'operations',
    name: 'Operations',
    seoTitle: 'Operations Jobs at Tech Companies',
    description:
      'Find business operations, strategy and supply chain jobs at tech companies, matched to your industry context. See why "operations" is not one job.',
    intro:
      'Operations is the clearest example of why titles mislead. Operations at a marketplace is not operations at a payments company, and neither is business operations at a SaaS startup. Hunt matches you on the industry context you have worked in.',
    lookFor: [
      'Experience in the same kind of business: marketplace, payments, logistics or SaaS.',
      'Process improvement with measurable results, such as cost, speed or quality.',
      'Comfort with data and tooling, from spreadsheets and SQL to workflow systems.',
      'Leadership and cross-functional influence at the right level.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: 'The same word hides very different responsibilities.',
      items: [
        { label: 'Marketplace operations', text: 'Supply and demand balance, trust and safety, and logistics between two sides.' },
        { label: 'Payments operations', text: 'Risk, compliance, partner management and reconciliation.' },
        { label: 'Business operations or strategy', text: 'Planning, reporting and cross-functional programs for leadership.' },
      ],
    },
    fitSignals: [
      'Your previous companies operate in a similar way to the one hiring.',
      'You have run a process or program with measurable outcomes.',
      'You know the metrics the team is accountable for.',
      'Your seniority matches the scope of the role.',
    ],
    mismatches: [
      'Treating every operations job as interchangeable.',
      'Applying to payments or compliance-heavy roles without domain experience.',
      'Leading with tasks rather than results.',
    ],
    faqs: [
      {
        question: 'Why are operations jobs so hard to match?',
        answer:
          'Because the word covers very different work. Job boards file them under one category, while recruiters hire for the specific domain. See our guide on why LinkedIn cannot find you the right jobs.',
      },
      {
        question: 'Is business operations the same as strategy?',
        answer:
          'They overlap. Business operations often runs recurring programs and planning, while strategy focuses on analysis for decisions. Read the responsibilities to tell them apart.',
      },
      {
        question: 'How do I move between industries in operations?',
        answer:
          'Find the closest bridge, such as a similar process or metric, and state it plainly. Context mismatch is the most common reason operations applications go unanswered.',
      },
    ],
    relatedPosts: ['why-linkedin-cant-find-you-jobs', 'how-to-check-job-fit-before-applying', 'why-no-response-to-job-applications'],
  },
  {
    slug: 'people-recruiting',
    family: 'people',
    name: 'People, HR and recruiting',
    seoTitle: 'HR, People and Recruiting Jobs in Tech',
    description:
      'Find recruiter, people operations and HR business partner jobs at tech companies, matched to your experience. See what hiring teams look for.',
    intro:
      'People teams hire on specialty: technical recruiting, people operations, HR business partnering and total rewards are separate tracks. Hunt matches you on the part of people work you have actually done.',
    lookFor: [
      'Experience in the same speciality and function being hired for.',
      'Familiarity with the company stage: startup, scale-up or large organization.',
      'Metrics you owned, such as time to fill, retention or program adoption.',
      'Tooling experience, such as applicant tracking systems and HR platforms.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: 'People roles are narrower than they sound.',
      items: [
        { label: 'Technical recruiter', text: 'Sourcing and closing engineers; strong market and pipeline skills.' },
        { label: 'People operations', text: 'Systems, onboarding, policy and employee programs.' },
        { label: 'HR business partner', text: 'Advising leaders on org design, performance and employee relations.' },
      ],
    },
    fitSignals: [
      'You have worked in the same speciality and company stage.',
      'You can share outcomes: hires, time to fill or program results.',
      'You know the tools the team uses.',
      'Your experience matches the geography and employment rules involved.',
    ],
    mismatches: [
      'Applying to HRBP roles with only recruiting experience.',
      'Leaving out hiring volume and outcomes.',
      'Overlooking location-specific employment knowledge.',
    ],
    faqs: [
      {
        question: 'How do I get into tech recruiting?',
        answer:
          'Show sourcing and closing results, ideally in a comparable market. Agency experience is a common route in. Apply early, since recruiting roles attract many applicants.',
      },
      {
        question: 'Is people operations different from HR?',
        answer:
          'People operations is typically systems and program focused. HR business partners advise managers. The titles are used loosely, so read the posting.',
      },
      {
        question: 'Where can I find people team jobs early?',
        answer:
          'Check company career pages directly, or use Hunt to be alerted to matching new roles.',
      },
    ],
    relatedPosts: ['what-recruiters-look-for-in-a-resume', 'how-to-follow-up-on-a-job-application', 'does-ats-reject-your-resume'],
  },
  {
    slug: 'finance',
    family: 'finance',
    name: 'Finance',
    seoTitle: 'Finance and Accounting Jobs in Tech',
    description:
      'Find FP&A, accounting and finance jobs at tech companies, matched to your experience and level, from company career pages. See what teams look for.',
    intro:
      'Finance roles in tech divide into accounting, FP&A, tax, treasury and strategic finance. Each expects specific technical grounding. Hunt matches you to the discipline you have practiced.',
    lookFor: [
      'Experience in the specific discipline, and the relevant credentials where required.',
      'Familiarity with the finance stack: ERP, planning tools and spreadsheets or SQL.',
      'Experience at a similar company stage and size, such as startup or public company.',
      'Business partnering skill: explaining numbers to non-finance leaders.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: '"Finance manager" can sit in very different parts of the business.',
      items: [
        { label: 'FP&A', text: 'Forecasting, budgets and decision support for business teams.' },
        { label: 'Accounting and controllership', text: 'Close, reporting, audit and technical accounting.' },
        { label: 'Strategic finance', text: 'Modeling, fundraising support and board-level analysis.' },
      ],
    },
    fitSignals: [
      'You have done the discipline at a similar company stage.',
      'You hold the credentials the posting treats as required.',
      'You know the tools the team lists.',
      'You can describe the scale of the numbers you worked with.',
    ],
    mismatches: [
      'Applying to technical accounting roles from FP&A, or the reverse.',
      'Overlooking required credentials or licensing.',
      'Ignoring public versus private company differences.',
    ],
    faqs: [
      {
        question: 'Do finance jobs at tech companies require a CPA?',
        answer:
          'Accounting and controllership roles often prefer or require it. FP&A and strategic finance roles usually weigh modeling and business experience more heavily.',
      },
      {
        question: 'What is the difference between FP&A and accounting?',
        answer:
          'FP&A looks forward with planning and forecasting. Accounting looks backward, recording and reporting what happened accurately.',
      },
      {
        question: 'How can I find finance jobs earlier?',
        answer:
          'Watch company career pages and apply in the first days, or use Hunt to be alerted to new matching roles.',
      },
    ],
    relatedPosts: ['how-to-check-job-fit-before-applying', 'how-to-tailor-your-resume-to-a-job-description', 'why-no-response-to-job-applications'],
  },
  {
    slug: 'legal-compliance',
    family: 'legal',
    name: 'Legal and compliance',
    seoTitle: 'Legal and Compliance Jobs in Tech',
    description:
      'Find counsel, paralegal and compliance jobs at tech companies, matched to your specialty and experience, from company career pages.',
    intro:
      'Legal and compliance hiring is specialist and credential-driven: commercial contracts, privacy, employment, regulatory and compliance operations rarely overlap. Hunt matches you on the area of law or compliance you have practiced.',
    lookFor: [
      'The right bar admission or qualification for the jurisdiction.',
      'Experience in the exact area: commercial, privacy, IP, employment, regulatory or compliance.',
      'Familiarity with the industry and its regulations.',
      'Business-minded advice that helps teams move, not only flags risk.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: '"Counsel" can describe very different practices.',
      items: [
        { label: 'Commercial counsel', text: 'Customer and vendor contracts, negotiation and deal support.' },
        { label: 'Privacy or regulatory counsel', text: 'Data protection, regulatory change and policy.' },
        { label: 'Compliance manager', text: 'Programs, controls, audits and evidence for regulators and customers.' },
      ],
    },
    fitSignals: [
      'You have practiced the exact area in a comparable industry.',
      'Your qualifications match the jurisdiction.',
      'You can describe the kinds of matters you handled.',
      'Your seniority matches the independence the role expects.',
    ],
    mismatches: [
      'Applying across unrelated specialities.',
      'Overlooking jurisdiction and qualification requirements.',
      'Describing roles without the matter types and scale.',
    ],
    faqs: [
      {
        question: 'What do in-house legal teams in tech look for?',
        answer:
          'Specific experience in the needed area, the right qualifications and a practical, business-minded approach.',
      },
      {
        question: 'Can I move from a law firm to an in-house role?',
        answer:
          'It is a common move. Emphasize relevant matters and how you work with business teams.',
      },
      {
        question: 'Where do legal and compliance jobs get posted first?',
        answer:
          'Often on company career pages. Hunt monitors them and aims to alert you to matches as they are listed.',
      },
    ],
    relatedPosts: ['how-to-check-job-fit-before-applying', 'what-recruiters-look-for-in-a-resume', 'how-early-should-you-apply-to-a-job'],
  },
]

export const getRoleGuide = (slug: string) => ROLE_GUIDES.find((g) => g.slug === slug)
