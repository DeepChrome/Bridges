/* Russian beyond the app: films, cartoons, series, music, channels, tools and
 * books worth a learner's time (the owner, 2026-11-23: "I just watched the
 * movie brat and it was seriously so helpful piecing a lot of my learning
 * together. Would be cool to have a whole list of reputable Russian movies,
 * songs, podcasts, and other media and materials. Perhaps some other online
 * resources for learning too.").
 *
 * Hand-authored, like core/cast.js. Only what is well known and checkable:
 * a title, its English, the year and the maker, the level it suits, and one
 * line on why. Links go to a search (YouTube for anything watched or heard,
 * where much Soviet film and animation is free on the studios' own channels),
 * to the rights holder's own upload where one was found, or to a site's own
 * address; nothing here is hosted or played by the app.
 *
 *   level  where a learner can start to follow it: A2 (little speech, slow),
 *          B1 (everyday speech), B2 (fast, colloquial or literary)
 *   why    one short line, under ten words (tools/copy.mjs)
 *   yt     optional: a YouTube video id whose thumbnail is the card's picture
 *          (i.ytimg.com/vi/<id>/mqdefault.jpg). The rights holder's own
 *          upload or trailer, found with yt-dlp 2026-11-28. Where `url` is
 *          still a search, the video is a trailer, one episode of many, or
 *          not playable in every country (Союзмультфильм's uploads).
 */

const yt = (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
const web = (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;
const watch = (id) => `https://www.youtube.com/watch?v=${id}`;

export const MEDIA = [
  {
    id: "films", name: "Films",
    items: [
      { ru: "Брат", en: "Brother", year: 1997, by: "Алексей Балабанов", level: "B1", why: "Plain spoken Petersburg Russian of the nineties", url: watch("aDaaCGZz-Ok"), yt: "aDaaCGZz-Ok" },
      { ru: "Брат 2", en: "Brother 2", year: 2000, by: "Алексей Балабанов", level: "B1", why: "The sequel; much of it in Moscow and Chicago", url: watch("K9TRaGNnjEU"), yt: "K9TRaGNnjEU" },
      { ru: "Ирония судьбы, или С лёгким паром!", en: "The Irony of Fate", year: 1975, by: "Эльдар Рязанов", level: "B1", why: "The New Year's Eve film every Russian knows", url: watch("L5GnqepBJkE"), yt: "L5GnqepBJkE" },
      { ru: "Москва слезам не верит", en: "Moscow Does Not Believe in Tears", year: 1980, by: "Владимир Меньшов", level: "B1", why: "Won the Oscar for foreign film", url: watch("X7GuhjGZ-xs"), yt: "X7GuhjGZ-xs" },
      { ru: "Служебный роман", en: "Office Romance", year: 1977, by: "Эльдар Рязанов", level: "B1", why: "Office life and everyday talk, gently funny", url: watch("hR-1QGMK75c"), yt: "hR-1QGMK75c" },
      { ru: "Иван Васильевич меняет профессию", en: "Ivan Vasilievich: Back to the Future", year: 1973, by: "Леонид Гайдай", level: "B1", why: "A comedy quoted all over Russia", url: watch("TQ8onQu5QKY"), yt: "TQ8onQu5QKY" },
      { ru: "Бриллиантовая рука", en: "The Diamond Arm", year: 1969, by: "Леонид Гайдай", level: "B1", why: "Slapstick comedy; little hangs on long dialogue", url: watch("M9cGHdVbNXI"), yt: "M9cGHdVbNXI" },
      { ru: "Кавказская пленница", en: "Kidnapping, Caucasian Style", year: 1967, by: "Леонид Гайдай", level: "B1", why: "Another Gaidai classic of catchphrases", url: watch("0f1LxDfNpv0"), yt: "0f1LxDfNpv0" },
      { ru: "Белое солнце пустыни", en: "White Sun of the Desert", year: 1970, by: "Владимир Мотыль", level: "B1", why: "The film cosmonauts watch before a launch", url: watch("GqnqFhc9aho"), yt: "GqnqFhc9aho" },
      { ru: "Нелюбовь", en: "Loveless", year: 2017, by: "Андрей Звягинцев", level: "B2", why: "Modern Moscow family drama", url: web("Нелюбовь Звягинцев 2017"), yt: "R_Ne8nrpcKk" },
      { ru: "Левиафан", en: "Leviathan", year: 2014, by: "Андрей Звягинцев", level: "B2", why: "Small-town life in the far north", url: web("Левиафан Звягинцев 2014"), yt: "kGk2dLH_omI" },
      { ru: "Сталкер", en: "Stalker", year: 1979, by: "Андрей Тарковский", level: "B2", why: "Slow, clear speech; a landmark of cinema", url: watch("UPerb922QGM"), yt: "UPerb922QGM" },
    ],
  },
  {
    /* Films a learner has probably seen in English: the plot is known, so
       the Russian dub can be followed. Links are a search, never a host. */
    id: "known", name: "Films you know",
    items: [
      { ru: "Один дома", en: "Home Alone", year: 1990, by: "Крис Коламбус", level: "B1", why: "Short everyday lines; on Russian television every New Year", url: web("Один дома фильм смотреть на русском"), yt: "jEDaVHmw7r4" },
      { ru: "Шрек", en: "Shrek", year: 2001, by: "Эндрю Адамсон, Вики Дженсон", level: "B1", why: "Fast jokes in a much-loved Russian dub", url: web("Шрек мультфильм смотреть на русском"), yt: "CwXOrWvPBPk" },
      { ru: "Форрест Гамп", en: "Forrest Gump", year: 1994, by: "Роберт Земекис", level: "B1", why: "Slow, simple narration all the way through", url: web("Форрест Гамп фильм смотреть на русском"), yt: "QWgvv-slfj4" },
      { ru: "Назад в будущее", en: "Back to the Future", year: 1985, by: "Роберт Земекис", level: "B1", why: "Clear everyday dialogue over a plot you know", url: web("Назад в будущее фильм смотреть на русском"), yt: "qvsgGtivCgs" },
      { ru: "Король Лев", en: "The Lion King", year: 1994, by: "Роджер Аллерс, Роб Минкофф", level: "A2", why: "Simple speech, and the songs sung in Russian", url: web("Король Лев 1994 мультфильм смотреть на русском"), yt: "eHcZlPpNt0Q" },
      { ru: "Гарри Поттер и философский камень", en: "Harry Potter and the Philosopher's Stone", year: 2001, by: "Крис Коламбус", level: "B1", why: "School talk and clear speech from the children", url: web("Гарри Поттер и философский камень фильм смотреть на русском"), yt: "VyHV0BRtdxo" },
      { ru: "В поисках Немо", en: "Finding Nemo", year: 2003, by: "Эндрю Стэнтон", level: "A2", why: "Short, simple lines, repeated often", url: web("В поисках Немо мультфильм смотреть на русском") },
      { ru: "Титаник", en: "Titanic", year: 1997, by: "Джеймс Кэмерон", level: "B1", why: "Long, unhurried conversations in plain words", url: web("Титаник 1997 фильм смотреть на русском"), yt: "CHekzSiZjrY" },
      { ru: "Матрица", en: "The Matrix", year: 1999, by: "Лана и Лилли Вачовски", level: "B1", why: "Slow, deliberate dialogue between the action", url: web("Матрица 1999 фильм смотреть на русском") },
      { ru: "Ледниковый период", en: "Ice Age", year: 2002, by: "Крис Уэдж", level: "A2", why: "Short jokes in simple words", url: web("Ледниковый период 2002 мультфильм смотреть на русском"), yt: "i4noiCRJRoE" },
      { ru: "История игрушек", en: "Toy Story", year: 1995, by: "Джон Лассетер", level: "A2", why: "Toys talking in short everyday sentences", url: web("История игрушек мультфильм смотреть на русском") },
      { ru: "Холодное сердце", en: "Frozen", year: 2013, by: "Крис Бак, Дженнифер Ли", level: "A2", why: "Songs just as well known in Russian", url: web("Холодное сердце мультфильм смотреть на русском"), yt: "TbQm5doF_Uc" },
    ],
  },
  {
    id: "cartoons", name: "Cartoons",
    items: [
      { ru: "Ну, погоди!", en: "Well, Just You Wait!", year: 1969, by: "Союзмультфильм", level: "A2", why: "A wolf chases a hare; almost no words", url: yt("Ну погоди Союзмультфильм"), yt: "jlyzTjzseOk" },
      { ru: "Маша и Медведь", en: "Masha and the Bear", year: 2009, by: "Анимаккорд", level: "A2", why: "Short episodes in simple, clear Russian", url: yt("Маша и Медведь"), yt: "1V3ZY_TXKwU" },
      { ru: "Винни-Пух", en: "Winnie-the-Pooh", year: 1969, by: "Фёдор Хитрук", level: "A2", why: "The Soviet Pooh, slow and much quoted", url: yt("Винни-Пух Союзмультфильм"), yt: "5GE1DmY-qdI" },
      { ru: "Трое из Простоквашино", en: "Three from Prostokvashino", year: 1978, by: "Союзмультфильм", level: "A2", why: "A boy, a cat and a dog in the country", url: yt("Трое из Простоквашино Союзмультфильм"), yt: "cK8af0m4HpA" },
      { ru: "Крокодил Гена и Чебурашка", en: "Gena the Crocodile and Cheburashka", year: 1969, by: "Роман Качанов", level: "A2", why: "Gentle stories; the 1971 film has the birthday song", url: yt("Крокодил Гена Союзмультфильм"), yt: "aMHFMdAaBTQ" },
      { ru: "Ёжик в тумане", en: "Hedgehog in the Fog", year: 1975, by: "Юрий Норштейн", level: "A2", why: "Ten quiet minutes, often called the best cartoon", url: yt("Ёжик в тумане Норштейн"), yt: "_Rugwd8ZNHY" },
      { ru: "Смешарики", en: "Kikoriki", year: 2004, by: "Riki Group", level: "A2", why: "Short episodes for children, everyday words", url: yt("Смешарики"), yt: "YE2IL5kPZBo" },
    ],
  },
  {
    id: "series", name: "Series",
    items: [
      { ru: "Кухня", en: "Kitchen", year: 2012, by: "СТС", level: "B1", why: "Restaurant sitcom, everyday spoken Russian", url: watch("8Cb-kMNNn1w"), yt: "8Cb-kMNNn1w" },
      { ru: "Интерны", en: "Interns", year: 2010, by: "ТНТ", level: "B1", why: "Hospital sitcom; fast but simple jokes", url: watch("W8n52P1Fg5Q"), yt: "W8n52P1Fg5Q" },
      { ru: "Мастер и Маргарита", en: "The Master and Margarita", year: 2005, by: "Владимир Бортко", level: "B2", why: "Bulgakov's novel, closely followed", url: yt("Мастер и Маргарита Бортко") },
      { ru: "Слово пацана. Кровь на асфальте", en: "The Boy's Word: Blood on the Asphalt", year: 2023, by: "Жора Крыжовников", level: "B2", why: "Street slang of the eighties; very popular", url: web("Слово пацана сериал"), yt: "y0aRbsNtqAE" },
    ],
  },
  {
    id: "music", name: "Music",
    items: [
      { ru: "Кино — «Группа крови»", en: "Kino, Blood Type", year: 1988, by: "Виктор Цой", level: "B1", why: "Clear, slow lyrics; a rock anthem", url: watch("xtxjm7ciwmc"), yt: "xtxjm7ciwmc" },
      { ru: "Кино — «Звезда по имени Солнце»", en: "Kino, A Star Called the Sun", year: 1989, by: "Виктор Цой", level: "B1", why: "Simple words, easy to sing along", url: watch("b8EqSR4VNuY"), yt: "b8EqSR4VNuY" },
      { ru: "ДДТ — «Что такое осень»", en: "DDT, What Is Autumn", year: 1991, by: "Юрий Шевчук", level: "B1", why: "Each line answers the title's question", url: watch("LvaYk-phy14"), yt: "LvaYk-phy14" },
      { ru: "Земфира — «Хочешь?»", en: "Zemfira, Do You Want?", year: 2000, by: "Земфира", level: "B1", why: "Short repeated questions, good for listening", url: watch("xpJ_fYyAeYk"), yt: "xpJ_fYyAeYk" },
      { ru: "Сплин — «Выхода нет»", en: "Splean, There Is No Way Out", year: 1998, by: "Александр Васильев", level: "B1", why: "Slow rock with clear diction", url: watch("SDTD4pL0mLc"), yt: "SDTD4pL0mLc" },
      { ru: "Би-2 — «Полковнику никто не пишет»", en: "Bi-2, No One Writes to the Colonel", year: 2000, by: "Би-2", level: "B1", why: "Played in Brother 2", url: watch("1u7WN2zBEDc"), yt: "1u7WN2zBEDc" },
      { ru: "Мумий Тролль — «Владивосток 2000»", en: "Mumiy Troll, Vladivostok 2000", year: 1997, by: "Илья Лагутенко", level: "B2", why: "A classic of Russian rock of the nineties", url: watch("nj5nuYYrZvg"), yt: "nj5nuYYrZvg" },
      { ru: "Монеточка — «Каждый раз»", en: "Monetochka, Every Time", year: 2018, by: "Монеточка", level: "B1", why: "Modern pop, clearly sung", url: watch("qyrDASgwAI8"), yt: "qyrDASgwAI8" },
      { ru: "Владимир Высоцкий — «Кони привередливые»", en: "Vladimir Vysotsky, Fastidious Horses", year: 1972, by: "Владимир Высоцкий", level: "B2", why: "The great bard; dense, poetic Russian", url: watch("vA0aWBGqTR4"), yt: "vA0aWBGqTR4" },
    ],
  },
  {
    id: "channels", name: "Channels and podcasts",
    items: [
      { ru: "Easy Russian", en: "Street interviews, subtitled in both languages", level: "A2", why: "Real people in the street, subtitled; in Immerse already", url: yt("Easy Russian"), yt: "G3fGvuFg7x4" },
      { ru: "Russian Readers", en: "Grammar lessons taught in English", level: "A2", why: "Each case explained clearly, one video each", url: "https://www.youtube.com/@russianreaders", yt: "4JPOYXRxNy0" },
      { ru: "Russian with Max", en: "Podcast and videos in slow Russian", level: "B1", why: "Slow, clear Russian about Russian life", url: yt("Russian with Max"), yt: "FYYJ1kdCLPU" },
      { ru: "Мосфильм", en: "Mosfilm, the studio's own channel", level: "B1", why: "Many Soviet classics free, many with subtitles", url: yt("Мосфильм официальный канал"), yt: "8tJPKSz6Gaw" },
      { ru: "Союзмультфильм", en: "Soyuzmultfilm, the studio's own channel", level: "A2", why: "The Soviet cartoons, free", url: yt("Союзмультфильм официальный канал"), yt: "cHeRDRAxowQ" },
      { ru: "Арзамас", en: "Arzamas, lectures and podcasts on Russian culture", level: "B2", why: "Russian culture explained to Russians", url: "https://arzamas.academy", yt: "g_45uwlOVNM" },
    ],
  },
  {
    id: "tools", name: "Tools online",
    items: [
      { ru: "OpenRussian", en: "Dictionary with every form and stress", level: "A2", why: "Where this app's dictionary comes from", url: "https://en.openrussian.org" },
      { ru: "Forvo", en: "Words said by native speakers", level: "A2", why: "Hear how a real person says a word", url: "https://forvo.com/languages/ru/" },
      { ru: "Reverso Context", en: "Phrases in real translated sentences", level: "B1", why: "See how a phrase is used in context", url: "https://context.reverso.net/translation/russian-english/" },
      { ru: "Wiktionary", en: "Meanings, tables, etymology", level: "B1", why: "Deep entries, including rare words", url: "https://en.wiktionary.org/wiki/Category:Russian_language" },
      { ru: "Tatoeba", en: "Sentences with translations", level: "A2", why: "Many of this app's examples come from here", url: "https://tatoeba.org" },
      { ru: "Национальный корпус русского языка", en: "Russian National Corpus", level: "B2", why: "Search how real Russian texts use a word", url: "https://ruscorpora.ru" },
    ],
  },
  {
    id: "books", name: "Books",
    items: [
      { ru: "The New Penguin Russian Course", en: "Nicholas J. Brown", level: "A2", why: "A thorough classic self-study course", url: web("The New Penguin Russian Course Nicholas Brown") },
      { ru: "A Comprehensive Russian Grammar", en: "Terence Wade", level: "B1", why: "The reference grammar to look things up in", url: web("A Comprehensive Russian Grammar Terence Wade") },
      { ru: "Short Stories in Russian for Beginners", en: "Olly Richards", level: "A2", why: "Short graded stories with summaries", url: web("Short Stories in Russian for Beginners Olly Richards") },
    ],
  },
];

/* The shape the list promises: every item a name, a level, a short why and
   an address; a picture, where there is one, a real video id; no group or
   title listed twice. */
export function checkMedia() {
  const errors = [];
  const groups = new Set();
  for (const g of MEDIA) {
    if (groups.has(g.id)) errors.push(`${g.id}: group id used twice`);
    groups.add(g.id);
    const titles = new Set();
    for (const x of g.items) {
      if (!x.ru || !x.en || !x.url || !/^https:\/\//.test(x.url)) errors.push(`${g.id}: ${x.ru || "?"} is missing a field`);
      if (!["A2", "B1", "B2"].includes(x.level)) errors.push(`${g.id}: ${x.ru} level ${x.level}`);
      if (!x.why || x.why.split(/\s+/).length > 10) errors.push(`${g.id}: ${x.ru} why over ten words`);
      if (x.yt !== undefined && !/^[\w-]{11}$/.test(x.yt)) errors.push(`${g.id}: ${x.ru} yt is not a video id`);
      if (titles.has(x.ru)) errors.push(`${g.id}: ${x.ru} listed twice`);
      titles.add(x.ru);
    }
  }
  return errors;
}
