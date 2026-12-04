/* Films, cartoons, series and music in Russian that play inside the app
 * (Immerse → Other). The list began as Russian beyond the app (the owner,
 * 2026-11-23: "a whole list of reputable Russian movies, songs, podcasts…");
 * on 2026-12-04 he cut it to what plays here: "If it's not a link to a live
 * movie, cartoon that can be embedded in the app, i dont want it in there".
 * So: no searches, trailers, books or sites, and «Брат» has its own tab.
 *
 * Hand-authored, like core/cast.js. Each item: a title, its English, the year
 * and the maker, the level it suits, one line on why, and `yt`, the rights
 * holder's own full upload, checked to play embedded with
 * tools/yt_embed.mjs. The same ids are harvested as the library's "Picks"
 * (data/curated/channels.json), so one with captions opens with the library's
 * transcript and words; one without plays in the app's player with YouTube's
 * captions (Immerse.js pickTarget).
 *
 *   level  where a learner can start to follow it: A2 (little speech, slow),
 *          B1 (everyday speech), B2 (fast, colloquial or literary)
 *   why    one short line, under ten words (tools/copy.mjs)
 */
export const MEDIA = [
  {
    id: "films", name: "Films",
    items: [
      { ru: "Ирония судьбы, или С лёгким паром!", en: "The Irony of Fate", year: 1975, by: "Эльдар Рязанов", level: "B1", why: "The New Year's Eve film every Russian knows", yt: "L5GnqepBJkE" },
      { ru: "Москва слезам не верит", en: "Moscow Does Not Believe in Tears", year: 1980, by: "Владимир Меньшов", level: "B1", why: "Won the Oscar for foreign film", yt: "X7GuhjGZ-xs" },
      { ru: "Служебный роман", en: "Office Romance", year: 1977, by: "Эльдар Рязанов", level: "B1", why: "Office life and everyday talk, gently funny", yt: "hR-1QGMK75c" },
      { ru: "Иван Васильевич меняет профессию", en: "Ivan Vasilievich: Back to the Future", year: 1973, by: "Леонид Гайдай", level: "B1", why: "A comedy quoted all over Russia", yt: "TQ8onQu5QKY" },
      { ru: "Бриллиантовая рука", en: "The Diamond Arm", year: 1969, by: "Леонид Гайдай", level: "B1", why: "Slapstick comedy; little hangs on long dialogue", yt: "M9cGHdVbNXI" },
      { ru: "Кавказская пленница", en: "Kidnapping, Caucasian Style", year: 1967, by: "Леонид Гайдай", level: "B1", why: "Another Gaidai classic of catchphrases", yt: "0f1LxDfNpv0" },
      { ru: "Белое солнце пустыни", en: "White Sun of the Desert", year: 1970, by: "Владимир Мотыль", level: "B1", why: "The film cosmonauts watch before a launch", yt: "GqnqFhc9aho" },
      { ru: "Сталкер", en: "Stalker", year: 1979, by: "Андрей Тарковский", level: "B2", why: "Slow, clear speech; a landmark of cinema", yt: "UPerb922QGM" },
      { ru: "Джентльмены удачи", en: "Gentlemen of Fortune", year: 1971, by: "Александр Серый", level: "B1", why: "Prison slang meets a kindergarten teacher", yt: "8tJPKSz6Gaw" },
    ],
  },
  {
    id: "cartoons", name: "Cartoons",
    items: [
      { ru: "Ну, погоди!", en: "Well, Just You Wait!", year: 1969, by: "Союзмультфильм", level: "A2", why: "A wolf chases a hare; almost no words", yt: "jlyzTjzseOk" },
      { ru: "Маша и Медведь", en: "Masha and the Bear", year: 2009, by: "Анимаккорд", level: "A2", why: "Short episodes in simple, clear Russian", yt: "1V3ZY_TXKwU" },
      { ru: "Винни-Пух", en: "Winnie-the-Pooh", year: 1969, by: "Фёдор Хитрук", level: "A2", why: "The Soviet Pooh, slow and much quoted", yt: "5GE1DmY-qdI" },
      { ru: "Трое из Простоквашино", en: "Three from Prostokvashino", year: 1978, by: "Союзмультфильм", level: "A2", why: "A boy, a cat and a dog in the country", yt: "cK8af0m4HpA" },
      { ru: "Крокодил Гена и Чебурашка", en: "Gena the Crocodile and Cheburashka", year: 1969, by: "Роман Качанов", level: "A2", why: "Gentle stories; the 1971 film has the birthday song", yt: "aMHFMdAaBTQ" },
      { ru: "Ёжик в тумане", en: "Hedgehog in the Fog", year: 1975, by: "Юрий Норштейн", level: "A2", why: "Ten quiet minutes, often called the best cartoon", yt: "_Rugwd8ZNHY" },
      { ru: "Смешарики", en: "Kikoriki", year: 2004, by: "Riki Group", level: "A2", why: "Short episodes for children, everyday words", yt: "YE2IL5kPZBo" },
      { ru: "Союзмультфильм: сборник", en: "Soyuzmultfilm, a collection", by: "Союзмультфильм", level: "A2", why: "Soviet cartoons back to back", yt: "cHeRDRAxowQ" },
    ],
  },
  {
    id: "series", name: "Series",
    items: [
      { ru: "Кухня", en: "Kitchen", year: 2012, by: "СТС", level: "B1", why: "Restaurant sitcom, everyday spoken Russian", yt: "8Cb-kMNNn1w" },
      { ru: "Интерны", en: "Interns", year: 2010, by: "ТНТ", level: "B1", why: "Hospital sitcom; fast but simple jokes", yt: "W8n52P1Fg5Q" },
    ],
  },
  {
    id: "music", name: "Music",
    items: [
      { ru: "Кино — «Группа крови»", en: "Kino, Blood Type", year: 1988, by: "Виктор Цой", level: "B1", why: "Clear, slow lyrics; a rock anthem", yt: "xtxjm7ciwmc" },
      { ru: "Кино — «Звезда по имени Солнце»", en: "Kino, A Star Called the Sun", year: 1989, by: "Виктор Цой", level: "B1", why: "Simple words, easy to sing along", yt: "b8EqSR4VNuY" },
      { ru: "ДДТ — «Что такое осень»", en: "DDT, What Is Autumn", year: 1991, by: "Юрий Шевчук", level: "B1", why: "Each line answers the title's question", yt: "LvaYk-phy14" },
      { ru: "Земфира — «Хочешь?»", en: "Zemfira, Do You Want?", year: 2000, by: "Земфира", level: "B1", why: "Short repeated questions, good for listening", yt: "xpJ_fYyAeYk" },
      { ru: "Сплин — «Выхода нет»", en: "Splean, There Is No Way Out", year: 1998, by: "Александр Васильев", level: "B1", why: "Slow rock with clear diction", yt: "SDTD4pL0mLc" },
      { ru: "Би-2 — «Полковнику никто не пишет»", en: "Bi-2, No One Writes to the Colonel", year: 2000, by: "Би-2", level: "B1", why: "Played in Brother 2", yt: "1u7WN2zBEDc" },
      { ru: "Мумий Тролль — «Владивосток 2000»", en: "Mumiy Troll, Vladivostok 2000", year: 1997, by: "Илья Лагутенко", level: "B2", why: "A classic of Russian rock of the nineties", yt: "nj5nuYYrZvg" },
      { ru: "Монеточка — «Каждый раз»", en: "Monetochka, Every Time", year: 2018, by: "Монеточка", level: "B1", why: "Modern pop, clearly sung", yt: "qyrDASgwAI8" },
      { ru: "Владимир Высоцкий — «Кони привередливые»", en: "Vladimir Vysotsky, Fastidious Horses", year: 1972, by: "Владимир Высоцкий", level: "B2", why: "The great bard; dense, poetic Russian", yt: "vA0aWBGqTR4" },
    ],
  },
];

/* The shape the list promises: every item a name, its English, a level, a
   short why and a video that plays in the app; no group or title listed twice. */
export function checkMedia() {
  const errors = [];
  const groups = new Set();
  for (const g of MEDIA) {
    if (groups.has(g.id)) errors.push(`${g.id}: group id used twice`);
    groups.add(g.id);
    const titles = new Set();
    for (const x of g.items) {
      if (!x.ru || !x.en) errors.push(`${g.id}: ${x.ru || "?"} is missing a field`);
      if (!["A2", "B1", "B2"].includes(x.level)) errors.push(`${g.id}: ${x.ru} level ${x.level}`);
      if (!x.why || x.why.split(/\s+/).length > 10) errors.push(`${g.id}: ${x.ru} why over ten words`);
      if (!/^[\w-]{11}$/.test(x.yt || "")) errors.push(`${g.id}: ${x.ru} has no video that plays in the app`);
      if (titles.has(x.ru)) errors.push(`${g.id}: ${x.ru} listed twice`);
      titles.add(x.ru);
    }
  }
  return errors;
}