// @ts-check
import { defineConfig, fontProviders } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { readdirSync, readFileSync } from 'node:fs';

// lastmod for the blogs, read from each post's front matter (`updated`, else
// `isoDate`). Only pages with a date someone actually set get one: a lastmod
// stamped with the build time on every page teaches Google to ignore it.
// Keyed by the post's URL path; each blog's index gets its newest post's date.
const postDates = {};
const newest = {};
for (const [dir, prefix] of [['./src/content/blog', '/blog/'], ['./src/content/blog-en', '/en/blog/']]) {
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.md'))) {
    const fm = readFileSync(`${dir}/${f}`, 'utf8').split('---')[1] ?? '';
    const field = (k) => fm.match(new RegExp(`^${k}:\\s*(\\S+)`, 'm'))?.[1];
    const date = field('updated') ?? field('isoDate');
    if (!date) continue;
    postDates[`${prefix}${f.replace(/\.md$/, '')}/`] = date;
    if (!newest[prefix] || date > newest[prefix]) newest[prefix] = date;
  }
}

export default defineConfig({
  site: 'https://jeyrun.com',
  integrations: [
    sitemap({
      filter: (page) => !page.includes('/app'),
      serialize(item) {
        const path = new URL(item.url).pathname;
        const date = postDates[path] ?? newest[path];
        if (date) item.lastmod = new Date(date).toISOString();
        return item;
      },
    }),
    react(),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
  // Fonts are downloaded at build time and served from this site, rather than
  // linked from fonts.googleapis.com. That was a render-blocking stylesheet on
  // another origin: two extra connections (googleapis for the CSS, gstatic for
  // the files) before a phone could draw a word. Self-hosted, the @font-face
  // rules are inlined, the page's main face is preloaded, and Astro adds a
  // metrics-matched fallback so text doesn't jump when the real font lands.
  // All four are variable fonts, so one file per subset covers every weight.
  fonts: [
    {
      provider: fontProviders.google(),
      name: 'Vazirmatn',
      cssVariable: '--font-vazirmatn',
      weights: ['300 800'],
      styles: ['normal'],
      subsets: ['arabic', 'latin'],
      fallbacks: ['Tahoma', 'sans-serif'],
    },
    {
      provider: fontProviders.google(),
      name: 'Lalezar',
      cssVariable: '--font-lalezar',
      weights: [400],
      styles: ['normal'],
      subsets: ['arabic', 'latin'],
      // Chained onto Vazirmatn in global.css for the Persian glyphs, so
      // no fallback of its own: an Arial here would catch them first.
      fallbacks: [],
    },
    {
      provider: fontProviders.google(),
      name: 'Space Grotesk',
      cssVariable: '--font-space-grotesk',
      weights: ['400 700'],
      styles: ['normal'],
      subsets: ['latin'],
      // Chained onto Vazirmatn in global.css for the Persian glyphs, so
      // no fallback of its own: an Arial here would catch them first.
      fallbacks: [],
    },
    {
      provider: fontProviders.google(),
      name: 'Inter',
      cssVariable: '--font-inter',
      weights: ['400 800'],
      styles: ['normal'],
      subsets: ['latin'],
      fallbacks: ['sans-serif'],
    },
  ],
  // The nav links opt in with data-astro-prefetch. They ask for "viewport":
  // the bar holding them is on screen the whole time, so all four destinations
  // are fetched while the member is reading the page they are already on, and
  // a tap then has nothing left to wait for. "tap" started the fetch on press,
  // which is better than nothing and still a wait. Four documents of about 7KB
  // is a cheap thing to spend to make the app feel instant.
  prefetch: { defaultStrategy: 'tap' },

  // Astro's HTML minifier collapses the newline between an inline element and
  // the word after it to nothing, so "<strong>ITRA</strong>\n با" shipped as
  // "ITRAبا". Costs ~3KB gzipped across the whole site to keep the spaces.
  compressHTML: false,
  // GitHub Pages serves each page from a folder and 301s /coach to /coach/.
  // The sitemap (directory build format) and canonicals use that slashed URL;
  // internal links end in a slash to match (see withSlash). 'ignore' rather
  // than 'always' so the /app links, which are not indexed, still work in dev.
  trailingSlash: 'ignore',
});
