// schema.org description of Salar, shared by both coach pages.
export const coachLd = (lang, site) => ({
  '@context': 'https://schema.org',
  '@type': 'Person',
  name: lang === 'fa' ? 'سالار پیری' : 'Salar Piri',
  alternateName: lang === 'fa' ? 'Salar Piri' : 'سالار پیری',
  jobTitle: lang === 'fa' ? 'مربی دو استقامت و اولترا' : 'Endurance and ultra running coach',
  url: new URL(lang === 'fa' ? '/coach/' : '/en/coach/', site).toString(),
  image: new URL('/images/salar-hero.jpg', site).toString(),
  worksFor: { '@type': 'SportsClub', name: lang === 'fa' ? 'جیران' : 'Jeyrun', url: new URL('/', site).toString() },
  sameAs: [
    'https://www.strava.com/athletes/33620923',
    'https://www.instagram.com/salar.piri',
  ],
});
