# Search discoverability

Shared metadata lives in `_includes/seo.html`; `_includes/head.html` includes it
for all main pages and articles, while standalone demos include it directly
without inheriting the main site's CSS or JavaScript.

## Publishing future content

- Notes in `_posts/` inherit the `article` layout, author identity, metadata,
  structured data, canonical URL, and sitemap entry automatically. `tldr`
  supplies the description (Markdown is stripped in metadata).
- Set `last_modified_at` to the actual update date when revising a note. Both
  visible article dates and sitemap/structured-data dates use that field.
- Keep `published: false` while drafting. Drafts are excluded from production.
- Standalone HTML demos need Jekyll front matter (`layout: null`, `title`,
  `description`) and `{% include seo.html %}` inside `<head>`.
- Keep existing `.html` and demo URLs stable. `/about.html` redirects to `/`
  and `/notes/` redirects to `/writing.html`.
- Do not add keywords or text hidden only for crawlers, artificial publication
  dates, or structured data claiming content or authorship that is not present.

## Verify a production build

Use the Ruby version in `.ruby-version`, then run:

```sh
JEKYLL_ENV=production bundle exec jekyll build
python3 script/check-seo
```

The script checks every sitemap entry and verifies that every published HTML
page has a unique title, description, canonical/social URLs, indexability, and
valid JSON-LD.

## Search Console

Use the URL-prefix property `https://simonsmida.github.io/`. Its HTML
verification token is configured in `_config.yml` and emitted on the homepage;
retain it after verification. Submit `https://simonsmida.github.io/sitemap.xml`
once — Jekyll keeps the sitemap up to date as content is published.
