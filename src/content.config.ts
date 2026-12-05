import { defineCollection, reference, z } from 'astro:content';
import { glob } from 'astro/loaders';

const blog = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/blog' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    tag: z.string(),
    date: z.string(),
    isoDate: z.date(),
    /** Set when a post is meaningfully revised; feeds dateModified and the sitemap's lastmod. */
    updated: z.date().optional(),
    readTime: z.string().optional(),
    /** File name in src/assets/gallery, used for link previews. */
    heroImage: z.string(),
    /** Ids (file names) of the posts suggested at the end. */
    related: z.array(reference('blog')),
    /** Set when the post is based on someone else's article. */
    source: z.object({ name: z.string(), url: z.url() }).optional(),
  }),
});

export const collections = { blog };
