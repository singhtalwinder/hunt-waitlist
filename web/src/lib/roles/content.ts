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
  {
    slug: 'hardware-engineering',
    family: 'hardware',
    name: 'Hardware engineer',
    seoTitle: 'Hardware and Physical Engineering Jobs You Fit',
    description:
      'Find mechanical, electrical, manufacturing and hardware engineering jobs matched to your discipline, from company career pages. See what teams look for.',
    intro:
      'Physical engineering is split by discipline. A mechanical design role, an electrical hardware role and a manufacturing engineer can share a level and have almost no overlapping tools. Hunt matches you on the systems you have actually built.',
    lookFor: [
      'Hands-on work in the named discipline: mechanical, electrical, manufacturing, civil, or a hardware specialty.',
      'Tools and methods the team uses, such as CAD, FEA, PCB design, PLC, or the relevant lab and shop stack.',
      'Evidence you have taken a physical product, process or facility from design into build, test or production.',
      'The right environment: product company, plant, field service, construction or a regulated industry.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: '"Engineer" on a hardware or plant team is almost never a generalist seat.',
      items: [
        { label: 'Mechanical or product design', text: 'CAD, materials, tolerance and getting a part or assembly into production.' },
        { label: 'Electrical or electronics', text: 'Schematics, boards, power, RF or embedded hardware, often next to firmware.' },
        { label: 'Manufacturing or process', text: 'Yield, equipment, plant operations and taking a design through the shop floor.' },
      ],
    },
    fitSignals: [
      'Your last role used the same discipline and tools the posting names.',
      'You can point to a design, build or process you owned end to end.',
      'You have worked at a similar scale: prototype, factory, field or regulated product.',
      'Any missing tool is a close cousin of something you already use.',
    ],
    mismatches: [
      'Treating mechanical, electrical and manufacturing titles as interchangeable.',
      'Applying to software engineering roles on the strength of the word engineer.',
      'Skipping licenses, site, travel or safety requirements the role treats as load-bearing.',
    ],
    faqs: [
      {
        question: 'How do I find hardware engineering jobs that are not on LinkedIn?',
        answer:
          'Industrial, hardware and manufacturing employers often post first on their own career page or ATS. Hunt watches those sources and matches new roles to your background.',
      },
      {
        question: 'Should I apply if I have not used the exact CAD or EDA tool listed?',
        answer:
          'Usually yes if the discipline matches and you have used a close equivalent. Skip the role if the core domain is new to you, not because of one package name.',
      },
      {
        question: 'Are these jobs on-site more often than software roles?',
        answer:
          'Often. Labs, plants and hardware bring-up usually need a site. Read the posting for travel, shifts and whether remote design work is actually possible.',
      },
    ],
    relatedPosts: ['how-to-check-job-fit-before-applying', 'find-jobs-not-on-linkedin', 'how-early-should-you-apply-to-a-job'],
  },
  {
    slug: 'science-research',
    family: 'science',
    name: 'Science and research',
    seoTitle: 'Science, Lab and Research Jobs You Actually Fit',
    description:
      'Find scientist, lab, clinical research and R&D jobs matched to your field and methods, from company career pages. See what hiring teams look for.',
    intro:
      'Science hiring is field-specific. A chemist, a clinical research associate and a lab manager can sit in the same company with different methods, equipment and publications. Hunt matches you on the science you have practiced, not the word research.',
    lookFor: [
      'The named field and methods: chemistry, biology, clinical trials, lab operations or the relevant specialty.',
      'Hands-on work with the instruments, assays, protocols or data the team actually uses.',
      'The setting: industry R&D, CRO, hospital lab, academic group or regulated manufacturing.',
      'Evidence of independent work at the expected level, from technician through scientist or fellow.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: '"Scientist" and "research associate" hide very different days.',
      items: [
        { label: 'Bench or lab scientist', text: 'Assays, instruments, protocols and generating data in a lab.' },
        { label: 'Clinical research', text: 'Trials, sites, regulatory documentation and study operations.' },
        { label: 'R&D or specialist science', text: 'Method development, analysis and pushing a specific scientific problem forward.' },
      ],
    },
    fitSignals: [
      'You have worked in the same field with comparable methods and equipment.',
      'Your level matches the independence the team describes.',
      'You can name the techniques on the posting and point to work using them.',
      'You know the setting: industry, clinic, CRO or academic lab.',
    ],
    mismatches: [
      'Applying across unrelated fields because the word research appears.',
      'Treating technician, associate and scientist levels as interchangeable.',
      'Overlooking GLP, GCP, animal work or credential requirements.',
    ],
    faqs: [
      {
        question: 'Do industry science jobs require a PhD?',
        answer:
          'Scientist and specialist roles often prefer one. Technician, associate and many clinical operations roles weigh lab or trial experience more heavily. Read the posting for the real bar.',
      },
      {
        question: 'Can I move from academia into industry R&D?',
        answer:
          'It is a common move. Emphasize methods, independence and any product, trial or collaboration work, not only papers.',
      },
      {
        question: 'Where do lab and research jobs get posted first?',
        answer:
          'On company, hospital, CRO and institute career pages. Hunt monitors those sources and aims to alert you when a matching role is listed.',
      },
    ],
    relatedPosts: ['how-to-check-job-fit-before-applying', 'what-recruiters-look-for-in-a-resume', 'how-to-tailor-your-resume-to-a-job-description'],
  },
  {
    slug: 'healthcare',
    family: 'healthcare',
    name: 'Healthcare',
    seoTitle: 'Healthcare and Clinical Jobs You Actually Fit',
    description:
      'Find nursing, clinical, pharmacy and allied health jobs matched to your license and setting, from company career pages. See what teams look for.',
    intro:
      'Clinical hiring is license- and setting-specific. A bedside RN, a medical assistant and a pharmacist are not interchangeable, even in the same hospital. Hunt matches you on the credential and care setting you have actually worked in.',
    lookFor: [
      'A current license or certification that matches the role: RN, LPN, CNA, pharmacist, therapist or the named allied credential.',
      'Experience in the same setting: hospital, clinic, long-term care, home health, pharmacy or specialty practice.',
      'The patient population and acuity the team describes, not only the job title.',
      'Shift, on-call and documentation systems the posting treats as part of the job.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: 'Clinical titles collapse very different licenses and units into one label.',
      items: [
        { label: 'Bedside nursing', text: 'Unit-based care, ratios, acuity and the license the board requires.' },
        { label: 'Allied and support clinical', text: 'Medical assisting, therapy, imaging, pharmacy tech and similar licensed or certified work.' },
        { label: 'Pharmacy and specialty care', text: 'Dispensing, clinical pharmacy, or a named specialty with its own protocols.' },
      ],
    },
    fitSignals: [
      'Your license matches what the posting requires, in the right jurisdiction.',
      'You have worked in a comparable unit, clinic or care setting.',
      'You can describe the patient mix and systems you used.',
      'You already work the kind of shifts the role expects.',
    ],
    mismatches: [
      'Applying without the required license or compact.',
      'Treating clinic, ICU and long-term care as the same experience.',
      'Skipping credential, vaccination or background checks the employer will not waive.',
    ],
    faqs: [
      {
        question: 'Do I need a license before I apply?',
        answer:
          'For most clinical roles, yes. If you are waiting on a compact, endorsement or exam, say so clearly; many teams will not start without it.',
      },
      {
        question: 'How do I find healthcare jobs that are not on job boards?',
        answer:
          'Health systems and clinics often post first on their own career sites. Hunt watches those pages and matches new roles to your credential and setting.',
      },
      {
        question: 'Should I apply to every RN opening at a hospital?',
        answer:
          'No. Unit, acuity and schedule matter as much as the title. A handful of well-matched units beats a scatter of unrelated postings.',
      },
    ],
    relatedPosts: ['how-to-check-job-fit-before-applying', 'how-early-should-you-apply-to-a-job', 'why-no-response-to-job-applications'],
  },
  {
    slug: 'social-services',
    family: 'social_services',
    name: 'Social services',
    seoTitle: 'Social Work and Community Services Jobs You Fit',
    description:
      'Find social work, case management and community services jobs matched to your setting and credential, from organization career pages.',
    intro:
      'Social services hiring is setting-specific: child and family, housing, probation, community health and youth work look similar on paper and different in the caseload. Hunt matches you on the population and program you have actually served.',
    lookFor: [
      'Experience with the same population: children and families, housing, youth, probation or community health.',
      'The credential the role requires, such as a social work license, where it is listed as required.',
      'Caseload, documentation and the kind of visits or outreach the team actually does.',
      'The employer type: government, nonprofit, health system or community organization.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: '"Case manager" and "support worker" describe very different days.',
      items: [
        { label: 'Child and family', text: 'Safeguarding, family plans and statutory or agency process.' },
        { label: 'Housing and community', text: 'Tenancy, outreach, benefits and keeping people housed or connected to services.' },
        { label: 'Clinical or licensed social work', text: 'Assessment, counseling and licensed practice in a health or community setting.' },
      ],
    },
    fitSignals: [
      'You have served a comparable population in a similar program.',
      'Your credential matches what the posting requires.',
      'You can describe caseload, documentation and the setting you worked in.',
      'You already do the kind of visits, shifts or on-call the role expects.',
    ],
    mismatches: [
      'Applying across unrelated populations because the title is generic.',
      'Overlooking license, clearance or driving requirements.',
      'Treating clinical social work and community support as the same job.',
    ],
    faqs: [
      {
        question: 'Do social services jobs require a license?',
        answer:
          'Licensed clinical and some statutory roles do. Many support, outreach and housing roles weigh experience with the population more heavily. Read the posting for the real bar.',
      },
      {
        question: 'Where are these jobs posted first?',
        answer:
          'On council, nonprofit, health system and agency career pages, which is where Hunt looks. Many never get a long LinkedIn run.',
      },
      {
        question: 'How many roles should I apply to?',
        answer:
          'Let fit set the number. A few well-matched programs beat a scatter of unrelated caseloads.',
      },
    ],
    relatedPosts: ['what-recruiters-look-for-in-a-resume', 'how-to-follow-up-on-a-job-application', 'how-to-check-job-fit-before-applying'],
  },
  {
    slug: 'education',
    family: 'education',
    name: 'Education',
    seoTitle: 'Education, Teaching and Training Jobs You Fit',
    description:
      'Find teaching, school, curriculum and training jobs matched to your level and setting, from school and company career pages. See what teams look for.',
    intro:
      'Education hiring splits by age, subject and setting. A classroom teacher, an instructional designer and a corporate trainer can share a "instructor" title and have different credentials. Hunt matches you on the learners and setting you have actually taught.',
    lookFor: [
      'The same learners: early years, K-12, higher ed, adult, or workplace training.',
      'Subject, phase or program the posting names, plus any required teaching credential.',
      'The setting: school, college, district, edtech or an internal L&D team.',
      'Evidence you have planned, delivered and assessed learning with that group.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: '"Instructor" and "educator" hide very different rooms.',
      items: [
        { label: 'Classroom teaching', text: 'A phase or subject, a credential, and a school or college timetable.' },
        { label: 'Curriculum and instructional design', text: 'Building programs, courses and materials, often without a homeroom.' },
        { label: 'Workplace training', text: 'L&D, onboarding and skills programs inside a company, not a school.' },
      ],
    },
    fitSignals: [
      'You have taught or designed for the same age, subject or employee group.',
      'Your credential matches what the school or program requires.',
      'You can describe class size, tools and how you measured learning.',
      'You already work the calendar the role expects: term, academic year or corporate cycle.',
    ],
    mismatches: [
      'Applying to K-12 roles from corporate training without the required credential.',
      'Treating every instructor title as the same job.',
      'Overlooking background checks, certification and term dates.',
    ],
    faqs: [
      {
        question: 'Do I need a teaching license?',
        answer:
          'Most public school classroom roles do. Higher ed, tutoring, instructional design and many corporate training roles weigh subject experience more heavily.',
      },
      {
        question: 'Can I move from teaching into instructional design or L&D?',
        answer:
          'Yes, if you can show you have built programs, not only delivered someone else\'s. Spell out the design work.',
      },
      {
        question: 'Where do education jobs get posted first?',
        answer:
          'On district, school, university and company career pages. Hunt monitors those sources and matches new roles to your setting.',
      },
    ],
    relatedPosts: ['how-to-check-job-fit-before-applying', 'find-jobs-not-on-linkedin', 'how-to-tailor-your-resume-to-a-job-description'],
  },
  {
    slug: 'logistics',
    family: 'logistics',
    name: 'Logistics',
    seoTitle: 'Logistics, Driving and Warehouse Jobs You Fit',
    description:
      'Find driving, warehouse, dispatch and logistics jobs matched to your license and shift, from company career pages. See what hiring teams look for.',
    intro:
      'Logistics hiring is license- and site-specific. A CDL driver, a warehouse picker and a dispatcher share a supply chain and almost no daily work. Hunt matches you on the vehicle, site and shift you have actually worked.',
    lookFor: [
      'The right license or equipment: CDL class, forklift, or the named vehicle and route type.',
      'The same work: driving, warehouse, dispatch, shipping and receiving, or last mile.',
      'Shift, nights, weekends and physical requirements the posting treats as real.',
      'The operation: regional fleet, warehouse, grocery DC or last-mile delivery.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: '"Driver" and "warehouse associate" are not one job.',
      items: [
        { label: 'Driving', text: 'A license class, a route type and time on the road, not in the building.' },
        { label: 'Warehouse and material handling', text: 'Picking, packing, forklift and the physical pace of a DC or store back room.' },
        { label: 'Dispatch and fleet', text: 'Planning, radios, compliance and keeping vehicles and crews moving.' },
      ],
    },
    fitSignals: [
      'You hold the license or equipment cert the posting requires.',
      'You have done the same work on a comparable shift and site.',
      'You can describe route type, volume or the warehouse systems you used.',
      'You already accept the physical and hours requirements.',
    ],
    mismatches: [
      'Applying to CDL roles without the class or a clean record the insurer will accept.',
      'Treating driving, warehouse and dispatch as interchangeable.',
      'Skipping lift, overtime or overnight requirements you cannot meet.',
    ],
    faqs: [
      {
        question: 'Do I need a CDL before I apply?',
        answer:
          'For most tractor, tanker and heavy roles, yes. Warehouse, courier and some last-mile jobs do not. The posting will name the class if it is required.',
      },
      {
        question: 'Where do warehouse and driving jobs get posted first?',
        answer:
          'On carrier, retailer and 3PL career pages, often before job boards. Hunt watches those pages and matches new roles to your license and site experience.',
      },
      {
        question: 'Should I apply to every warehouse opening nearby?',
        answer:
          'No. Shift, equipment and physical requirements vary. Apply where your license, hours and body of work actually match.',
      },
    ],
    relatedPosts: ['how-early-should-you-apply-to-a-job', 'find-jobs-not-on-linkedin', 'why-no-response-to-job-applications'],
  },
  {
    slug: 'skilled-trades',
    family: 'skilled_trades',
    name: 'Skilled trades',
    seoTitle: 'Skilled Trades and Maintenance Jobs You Actually Fit',
    description:
      'Find electrician, mechanic, technician and maintenance jobs matched to your trade and ticket, from company career pages. See what teams look for.',
    intro:
      'Trades hiring is ticket- and tool-specific. An electrician, a diesel mechanic and a production operator can share a "technician" title and a different shop. Hunt matches you on the trade you have actually practiced.',
    lookFor: [
      'The named trade and any required license, apprenticeship or ticket.',
      'The equipment and environment: plant, fleet, construction, facilities or production line.',
      'Evidence you have diagnosed, installed, maintained or built the kind of work the posting describes.',
      'Shift, call-out, travel and physical requirements the employer will not waive.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: '"Technician" and "maintenance" hide different trades.',
      items: [
        { label: 'Licensed trade', text: 'Electrician, plumber, welder or similar, with the ticket the site requires.' },
        { label: 'Mechanic and field service', text: 'Vehicles, equipment or installed systems you diagnose and repair.' },
        { label: 'Production and plant', text: 'Operators, assemblers and maintenance keeping a line or facility running.' },
      ],
    },
    fitSignals: [
      'Your trade and ticket match what the posting requires.',
      'You have worked on comparable equipment in a similar site.',
      'You can describe the faults, installs or production work you owned.',
      'You already work the shifts and call-out pattern the role expects.',
    ],
    mismatches: [
      'Applying across unrelated trades because the word technician appears.',
      'Overlooking licenses, union status or safety tickets.',
      'Treating facilities, fleet and production maintenance as the same job.',
    ],
    faqs: [
      {
        question: 'Do I need a completed apprenticeship?',
        answer:
          'For licensed trades, usually yes or a clear path to it. Helper, operator and some maintenance roles weigh site experience more heavily. Read the posting.',
      },
      {
        question: 'Where do trades jobs get posted first?',
        answer:
          'On contractor, plant, fleet and facilities career pages. Hunt monitors those sources so you see matching roles as they are listed.',
      },
      {
        question: 'Should I apply if I have not used the exact equipment listed?',
        answer:
          'If the trade matches and you have used a close equivalent, usually yes. Skip it if the core trade is new, not because of one machine model.',
      },
    ],
    relatedPosts: ['find-jobs-not-on-linkedin', 'how-to-check-job-fit-before-applying', 'how-early-should-you-apply-to-a-job'],
  },
  {
    slug: 'retail-hospitality',
    family: 'retail_hospitality',
    name: 'Retail and hospitality',
    seoTitle: 'Retail, Hospitality and Food Service Jobs You Fit',
    description:
      'Find store, restaurant, hotel and guest-service jobs matched to your shift and setting, from company career pages. See what hiring teams look for.',
    intro:
      'Frontline hiring looks generic until you read the shift. A barista, a store supervisor and a hotel front desk role share customer contact and different service, hours and systems. Hunt matches you on the setting you have actually worked.',
    lookFor: [
      'The same setting: grocery, fashion retail, restaurant, hotel, gym or the named concept.',
      'The same work: cashier, floor, kitchen, guest services or shift lead.',
      'Hours the posting means: nights, weekends, open-to-close and seasonal peaks.',
      'Evidence you have handled volume, guests or a till in a comparable environment.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: '"Team member" and "associate" are not one kind of shift.',
      items: [
        { label: 'Retail floor', text: 'Stock, till, merchandising and the pace of a store.' },
        { label: 'Food and beverage', text: 'Kitchen, bar or service, with different tickets and close-down.' },
        { label: 'Hotel and guest services', text: 'Front desk, housekeeping or guest experience on a property timetable.' },
      ],
    },
    fitSignals: [
      'You have worked a comparable setting and shift pattern.',
      'You can describe volume, systems and the guest or customer mix.',
      'You already do nights, weekends or split shifts if the role needs them.',
      'Lead roles match the people and till responsibility you have actually had.',
    ],
    mismatches: [
      'Applying to kitchen roles from retail floor experience, or the reverse, without relevant work.',
      'Overlooking nights, weekends and physical requirements.',
      'Treating every "team member" posting as the same job.',
    ],
    faqs: [
      {
        question: 'Do I need prior restaurant or retail experience?',
        answer:
          'Many entry roles do not. Lead, kitchen and hotel roles usually do. The posting will say if they will train.',
      },
      {
        question: 'Where do these jobs get posted first?',
        answer:
          'On brand, franchise and property career pages, often in bursts. Hunt watches those pages and matches new roles to your setting.',
      },
      {
        question: 'Should I apply to every store nearby?',
        answer:
          'Apply where the hours and setting match. A few well-matched sites beat a scatter of unrelated concepts.',
      },
    ],
    relatedPosts: ['how-early-should-you-apply-to-a-job', 'why-no-response-to-job-applications', 'how-to-follow-up-on-a-job-application'],
  },
  {
    slug: 'media-creative',
    family: 'media',
    name: 'Media and creative',
    seoTitle: 'Media, Writing and Creative Jobs You Actually Fit',
    description:
      'Find writing, video, design-adjacent and production jobs matched to your craft, from company and studio career pages. See what teams look for.',
    intro:
      'Creative hiring is craft-specific. A journalist, a video producer and a motion designer can share a "content" label and a different book. Hunt matches you on the medium you have actually shipped.',
    lookFor: [
      'The named craft: writing, editing, video, audio, animation, illustration or production.',
      'A book or reel that matches the format and quality the team ships.',
      'The setting: newsroom, studio, in-house brand, agency or games.',
      'Tools and pipeline the posting treats as load-bearing, not a nice-to-have list.',
    ],
    sameTitle: {
      heading: 'Same title, different job',
      intro: '"Content" and "creative" hide different crafts.',
      items: [
        { label: 'Writing and editorial', text: 'Stories, scripts or copy, with an editor and a deadline.' },
        { label: 'Video, audio and production', text: 'Shoot, edit, sound or producing a show through a pipeline.' },
        { label: 'Art and motion', text: 'Illustration, animation, VFX or art direction with a visible craft.' },
      ],
    },
    fitSignals: [
      'Your book or reel is in the same medium the team ships.',
      'You have worked in a comparable setting: in-house, studio, newsroom or freelance to a similar brief.',
      'You can name the tools and the part of the pipeline you owned.',
      'Your level matches the independence the role describes.',
    ],
    mismatches: [
      'Applying across unrelated crafts because the word content appears.',
      'Sending a book that does not match the format they hire for.',
      'Treating marketing copy, journalism and motion design as the same job.',
    ],
    faqs: [
      {
        question: 'Do I need a full-time studio background?',
        answer:
          'Not always. A strong, relevant book often matters more. Staff roles still expect you have shipped on a deadline with other people.',
      },
      {
        question: 'Where do media and creative jobs get posted first?',
        answer:
          'On publisher, studio, agency and brand career pages. Hunt monitors those sources and matches new roles to your craft.',
      },
      {
        question: 'Should I apply if my book is close but not exact?',
        answer:
          'Yes if the medium matches. Skip it if they hire for a craft you have not practiced, not because of one software title.',
      },
    ],
    relatedPosts: ['how-to-check-job-fit-before-applying', 'what-recruiters-look-for-in-a-resume', 'find-jobs-not-on-linkedin'],
  },
]

export const getRoleGuide = (slug: string) => ROLE_GUIDES.find((g) => g.slug === slug)

/** Public jobs page for a classified family, or null when that family has no SEO guide yet. */
export function rolePageHref(family: string | null | undefined): string | null {
  if (!family) return null
  const g = ROLE_GUIDES.find((x) => x.family === family)
  return g ? `/jobs/${g.slug}` : null
}
