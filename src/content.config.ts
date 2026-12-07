import { defineCollection, reference, z } from 'astro:content';
import { glob } from 'astro/loaders';

// The two blogs share one shape. Each language is its own collection, so a
// post's `related` can only point at posts readers of that language can read.
const postSchema = (collection: 'blog' | 'blogEn') => z.object({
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
    related: z.array(reference(collection)),
    /** Set when the post is based on someone else's article. */
    source: z.object({ name: z.string(), url: z.url() }).optional(),
  });

const blog = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/blog' }),
  schema: postSchema('blog'),
});

const blogEn = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/blog-en' }),
  schema: postSchema('blogEn').extend({
    /** The Persian post this one translates: the pair get hreflang links. */
    fa: reference('blog').optional(),
  }),
});

export const collections = { blog, blogEn };
