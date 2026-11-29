# Blog

Posts are markdown files in `web/content/blog/<slug>.md`. The filename is the URL: `/blog/<slug>`. Posts are built at deploy time, so adding a file and deploying is all it takes. Sitemap, RSS (`/blog/feed.xml`), `llms.txt`, JSON-LD and the social image are generated automatically.

## Frontmatter

```yaml
---
title: H1 shown on the page
seoTitle: Shorter <title> text (the site adds " | Hunt"; keep title + suffix under about 60 chars)
description: Meta description, 110 to 165 characters
tldr: 1-2 sentence direct answer. Shown at the top of the post and fed to AI answer engines
category: Job search
date: 2026-11-29
updated: 2026-12-15        # optional, set when you materially revise a post
order: 3                   # optional tie-breaker for posts with the same date; lower first
keywords: primary keyword first, then variants
tags: comma, separated
related: other-post-slug, another-post-slug
ctaHeading: Optional override for the signup call-to-action
ctaText: Optional override
draft: true                # optional; hides the post everywhere
---
```

## Supported markdown

`## H2`, `### H3`, paragraphs, `-` and `1.` lists, `> callouts`, pipe tables, `---`, `**bold**`, `*italic*`, `` `code` ``, `[links](/blog/other-slug)`. Put `[[cta]]` on its own line to place the mid-article signup card. There are no images yet.

## Conventions that matter for SEO and AI answers

- Write H2s as the question people search. Answer it in the first sentence under the heading.
- End with `## Frequently asked questions`, using `###` for each question. Those become FAQPage structured data. Keep each answer self-contained.
- Link to at least two other posts. Internal links to non-existent posts fail `npm test`.
- Do not invent statistics. Attribute anything you cite or word it as a rule of thumb.
- Describe Hunt's alerts as something we "aim to" do. Do not promise timing we do not guarantee.

`npm test` checks title and description lengths, word count, FAQ presence, the CTA marker and that internal links resolve.

## Attribution

All signup links carry `utm_source=blog`, `utm_medium=<placement>` (inline, end, sidebar, nav, footer) and `utm_campaign=<post slug>`.
