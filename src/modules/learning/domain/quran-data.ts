/**
 * Quran reference data for the Hafs ʿan ʿĀṣim count (6,236 ayahs): surah
 * names, ayah counts, place of revelation and juz start points. No Quranic
 * text is stored; the reader loads text from a verified source (PRD §13).
 *
 * Meccan/Medinan follows the Tanzil project metadata. A few surahs (for
 * example 13, 55, 76, 98, 99) are classified differently by some scholars;
 * the classification is informational only.
 */

export interface SurahData {
  readonly number: number;
  readonly nameArabic: string;
  readonly nameEnglish: string;
  readonly transliteration: string;
  readonly ayahCount: number;
  readonly revelation: 'MECCAN' | 'MEDINAN';
}

type Row = readonly [string, string, string, number, 'MECCAN' | 'MEDINAN'];

const M = 'MECCAN';
const D = 'MEDINAN';

/** [Arabic name, English name, transliteration, ayahs, revelation], in surah order. */
const ROWS: readonly Row[] = [
  ['الفاتحة', 'The Opener', 'Al-Fatihah', 7, M],
  ['البقرة', 'The Cow', 'Al-Baqarah', 286, D],
  ['آل عمران', 'Family of Imran', "Ali 'Imran", 200, D],
  ['النساء', 'The Women', 'An-Nisa', 176, D],
  ['المائدة', 'The Table Spread', "Al-Ma'idah", 120, D],
  ['الأنعام', 'The Cattle', "Al-An'am", 165, M],
  ['الأعراف', 'The Heights', "Al-A'raf", 206, M],
  ['الأنفال', 'The Spoils of War', 'Al-Anfal', 75, D],
  ['التوبة', 'The Repentance', 'At-Tawbah', 129, D],
  ['يونس', 'Jonah', 'Yunus', 109, M],
  ['هود', 'Hud', 'Hud', 123, M],
  ['يوسف', 'Joseph', 'Yusuf', 111, M],
  ['الرعد', 'The Thunder', "Ar-Ra'd", 43, D],
  ['إبراهيم', 'Abraham', 'Ibrahim', 52, M],
  ['الحجر', 'The Rocky Tract', 'Al-Hijr', 99, M],
  ['النحل', 'The Bee', 'An-Nahl', 128, M],
  ['الإسراء', 'The Night Journey', 'Al-Isra', 111, M],
  ['الكهف', 'The Cave', 'Al-Kahf', 110, M],
  ['مريم', 'Mary', 'Maryam', 98, M],
  ['طه', 'Ta-Ha', 'Taha', 135, M],
  ['الأنبياء', 'The Prophets', 'Al-Anbya', 112, M],
  ['الحج', 'The Pilgrimage', 'Al-Hajj', 78, D],
  ['المؤمنون', 'The Believers', "Al-Mu'minun", 118, M],
  ['النور', 'The Light', 'An-Nur', 64, D],
  ['الفرقان', 'The Criterion', 'Al-Furqan', 77, M],
  ['الشعراء', 'The Poets', "Ash-Shu'ara", 227, M],
  ['النمل', 'The Ant', 'An-Naml', 93, M],
  ['القصص', 'The Stories', 'Al-Qasas', 88, M],
  ['العنكبوت', 'The Spider', "Al-'Ankabut", 69, M],
  ['الروم', 'The Romans', 'Ar-Rum', 60, M],
  ['لقمان', 'Luqman', 'Luqman', 34, M],
  ['السجدة', 'The Prostration', 'As-Sajdah', 30, M],
  ['الأحزاب', 'The Combined Forces', 'Al-Ahzab', 73, D],
  ['سبأ', 'Sheba', 'Saba', 54, M],
  ['فاطر', 'Originator', 'Fatir', 45, M],
  ['يس', 'Ya Sin', 'Ya-Sin', 83, M],
  ['الصافات', 'Those Who Set the Ranks', 'As-Saffat', 182, M],
  ['ص', 'The Letter Sad', 'Sad', 88, M],
  ['الزمر', 'The Troops', 'Az-Zumar', 75, M],
  ['غافر', 'The Forgiver', 'Ghafir', 85, M],
  ['فصلت', 'Explained in Detail', 'Fussilat', 54, M],
  ['الشورى', 'The Consultation', 'Ash-Shura', 53, M],
  ['الزخرف', 'The Ornaments of Gold', 'Az-Zukhruf', 89, M],
  ['الدخان', 'The Smoke', 'Ad-Dukhan', 59, M],
  ['الجاثية', 'The Crouching', 'Al-Jathiyah', 37, M],
  ['الأحقاف', 'The Wind-Curved Sandhills', 'Al-Ahqaf', 35, M],
  ['محمد', 'Muhammad', 'Muhammad', 38, D],
  ['الفتح', 'The Victory', 'Al-Fath', 29, D],
  ['الحجرات', 'The Rooms', 'Al-Hujurat', 18, D],
  ['ق', 'The Letter Qaf', 'Qaf', 45, M],
  ['الذاريات', 'The Winnowing Winds', 'Adh-Dhariyat', 60, M],
  ['الطور', 'The Mount', 'At-Tur', 49, M],
  ['النجم', 'The Star', 'An-Najm', 62, M],
  ['القمر', 'The Moon', 'Al-Qamar', 55, M],
  ['الرحمن', 'The Beneficent', 'Ar-Rahman', 78, D],
  ['الواقعة', 'The Inevitable', "Al-Waqi'ah", 96, M],
  ['الحديد', 'The Iron', 'Al-Hadid', 29, D],
  ['المجادلة', 'The Pleading Woman', 'Al-Mujadila', 22, D],
  ['الحشر', 'The Exile', 'Al-Hashr', 24, D],
  ['الممتحنة', 'She That Is to Be Examined', 'Al-Mumtahanah', 13, D],
  ['الصف', 'The Ranks', 'As-Saf', 14, D],
  ['الجمعة', 'The Congregation, Friday', "Al-Jumu'ah", 11, D],
  ['المنافقون', 'The Hypocrites', 'Al-Munafiqun', 11, D],
  ['التغابن', 'The Mutual Disillusion', 'At-Taghabun', 18, D],
  ['الطلاق', 'The Divorce', 'At-Talaq', 12, D],
  ['التحريم', 'The Prohibition', 'At-Tahrim', 12, D],
  ['الملك', 'The Sovereignty', 'Al-Mulk', 30, M],
  ['القلم', 'The Pen', 'Al-Qalam', 52, M],
  ['الحاقة', 'The Reality', 'Al-Haqqah', 52, M],
  ['المعارج', 'The Ascending Stairways', "Al-Ma'arij", 44, M],
  ['نوح', 'Noah', 'Nuh', 28, M],
  ['الجن', 'The Jinn', 'Al-Jinn', 28, M],
  ['المزمل', 'The Enshrouded One', 'Al-Muzzammil', 20, M],
  ['المدثر', 'The Cloaked One', 'Al-Muddaththir', 56, M],
  ['القيامة', 'The Resurrection', 'Al-Qiyamah', 40, M],
  ['الإنسان', 'The Man', 'Al-Insan', 31, D],
  ['المرسلات', 'The Emissaries', 'Al-Mursalat', 50, M],
  ['النبأ', 'The Tidings', 'An-Naba', 40, M],
  ['النازعات', 'Those Who Drag Forth', "An-Nazi'at", 46, M],
  ['عبس', 'He Frowned', "'Abasa", 42, M],
  ['التكوير', 'The Overthrowing', 'At-Takwir', 29, M],
  ['الانفطار', 'The Cleaving', 'Al-Infitar', 19, M],
  ['المطففين', 'The Defrauding', 'Al-Mutaffifin', 36, M],
  ['الانشقاق', 'The Sundering', 'Al-Inshiqaq', 25, M],
  ['البروج', 'The Mansions of the Stars', 'Al-Buruj', 22, M],
  ['الطارق', 'The Nightcomer', 'At-Tariq', 17, M],
  ['الأعلى', 'The Most High', "Al-A'la", 19, M],
  ['الغاشية', 'The Overwhelming', 'Al-Ghashiyah', 26, M],
  ['الفجر', 'The Dawn', 'Al-Fajr', 30, M],
  ['البلد', 'The City', 'Al-Balad', 20, M],
  ['الشمس', 'The Sun', 'Ash-Shams', 15, M],
  ['الليل', 'The Night', 'Al-Layl', 21, M],
  ['الضحى', 'The Morning Hours', 'Ad-Duhaa', 11, M],
  ['الشرح', 'The Relief', 'Ash-Sharh', 8, M],
  ['التين', 'The Fig', 'At-Tin', 8, M],
  ['العلق', 'The Clot', "Al-'Alaq", 19, M],
  ['القدر', 'The Power', 'Al-Qadr', 5, M],
  ['البينة', 'The Clear Proof', 'Al-Bayyinah', 8, D],
  ['الزلزلة', 'The Earthquake', 'Az-Zalzalah', 8, D],
  ['العاديات', 'The Coursers', "Al-'Adiyat", 11, M],
  ['القارعة', 'The Calamity', "Al-Qari'ah", 11, M],
  ['التكاثر', 'The Rivalry in World Increase', 'At-Takathur', 8, M],
  ['العصر', 'The Declining Day', "Al-'Asr", 3, M],
  ['الهمزة', 'The Traducer', 'Al-Humazah', 9, M],
  ['الفيل', 'The Elephant', 'Al-Fil', 5, M],
  ['قريش', 'Quraysh', 'Quraysh', 4, M],
  ['الماعون', 'The Small Kindnesses', "Al-Ma'un", 7, M],
  ['الكوثر', 'The Abundance', 'Al-Kawthar', 3, M],
  ['الكافرون', 'The Disbelievers', 'Al-Kafirun', 6, M],
  ['النصر', 'The Divine Support', 'An-Nasr', 3, D],
  ['المسد', 'The Palm Fiber', 'Al-Masad', 5, M],
  ['الإخلاص', 'The Sincerity', 'Al-Ikhlas', 4, M],
  ['الفلق', 'The Daybreak', 'Al-Falaq', 5, M],
  ['الناس', 'Mankind', 'An-Nas', 6, M],
];

export const SURAHS: readonly SurahData[] = ROWS.map(
  ([nameArabic, nameEnglish, transliteration, ayahCount, revelation], index) => ({
    number: index + 1,
    nameArabic,
    nameEnglish,
    transliteration,
    ayahCount,
    revelation,
  }),
);

export interface JuzStart {
  readonly number: number;
  readonly startSurah: number;
  readonly startAyah: number;
}

/** [surah, ayah] where each of the 30 juz begins. */
const JUZ_ROWS: readonly (readonly [number, number])[] = [
  [1, 1],
  [2, 142],
  [2, 253],
  [3, 93],
  [4, 24],
  [4, 148],
  [5, 82],
  [6, 111],
  [7, 88],
  [8, 41],
  [9, 93],
  [11, 6],
  [12, 53],
  [15, 1],
  [17, 1],
  [18, 75],
  [21, 1],
  [23, 1],
  [25, 21],
  [27, 56],
  [29, 46],
  [33, 31],
  [36, 28],
  [39, 32],
  [41, 47],
  [46, 1],
  [51, 31],
  [58, 1],
  [67, 1],
  [78, 1],
];

export const JUZ_STARTS: readonly JuzStart[] = JUZ_ROWS.map(([startSurah, startAyah], index) => ({
  number: index + 1,
  startSurah,
  startAyah,
}));

export const TOTAL_AYAHS = 6236;
export const MUSHAF_PAGES = 604;
