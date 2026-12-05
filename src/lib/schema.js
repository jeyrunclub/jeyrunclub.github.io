// Shared pieces of the JSON-LD the pages emit. The club gets one @id so every
// page's Service, Event or Blog points at the same entity the home page
// describes, rather than each restating a slightly different club.
const SITE = 'https://jeyrun.com';

export const abs = (path) => new URL(path, SITE).toString();

export const CLUB_ID = abs('/#club');

/** A reference to the club the home page defines in full. */
export const clubRef = (lang = 'fa') => ({
  '@type': 'SportsClub',
  '@id': CLUB_ID,
  name: lang === 'fa' ? 'جیران' : 'Jeyrun',
  url: abs('/'),
});

/**
 * The international races, as Events for an ItemList. Google accepts event
 * markup from listing pages as long as each event is shown on the page,
 * which every one of these is.
 */
export const raceEvents = (races, lang) => ({
  '@type': 'ItemList',
  itemListElement: races.map((r, i) => {
    const city = lang === 'fa' ? r.city : r.city_en;
    return {
      '@type': 'ListItem',
      position: i + 1,
      item: {
        '@type': 'SportsEvent',
        name: lang === 'fa' ? r.name : r.name_en,
        startDate: r.date,
        eventStatus: 'https://schema.org/EventScheduled',
        eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
        sport: 'Running',
        description: lang === 'fa'
          ? `${r.name}، ${city} — مسافت‌ها: ${r.distances}`
          : `${r.name_en}, ${city} — distances: ${r.distances_en}`,
        location: { '@type': 'Place', name: city, address: city },
      },
    };
  }),
});
