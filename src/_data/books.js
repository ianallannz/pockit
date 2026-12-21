// The first Pockit Books. Everything the /book page shows for a title lives here:
// edit a field and the cover, the column, the stage and the spine strip all follow.
//   place    where and when the book comes from, shown on the first provocations index. TO CHECK.
//   pages    page count shown under the covers on each title's section. PLACEHOLDER numbers, set the real ones.
//   readability   overall score out of ten, from pockit-books/tools (node tools/report.mjs). The label (Easy, Hard...) follows from it.
//   status   the small label on each title, e.g. "Coming soon", "First out", "Out now"
//   bg / ink / a1 / a2   the stage palette for the title (background, text, two accents)
//   quote    a short line from the book. TO CHECK against whichever edition you print.
//   cover    the finished cover wrap exported from /book-builder ("Cover image", jpg or webp): back + spine + front at trim
//            size, no bleed. Save it as src/images/book/<slug>.webp (or .jpg). The page crops the front, the back and the spine
//            out of it, and works the spine width out from its proportions: width / height x 160 mm, less 160.
//   poster   the large 1920s poster art behind each title's stage (any jpg/png/svg)
//   edge     optional: a page-edge texture photo for this book (default src/images/book/edge.jpg, else drawn hairlines)
import { fileURLToPath } from "node:url";
import { imageSize } from "../_lib/iso/image-size.mjs";

const RAW = [
  {
    n: 1, slug: "imitation-1", status: "Coming soon", readability: 6.7, pages: 84, place: "A monastery, 15th century",
    title: "The Imitation of Christ, I & II", sub: "Moral reflections for modern life", author: "Thomas à Kempis",
    poster: "/images/book/imitation-1.svg",
    cover: "/images/book/imitation-1.webp",
    bg: "#e9dfc6", ink: "#16140f", a1: "#c9301f", a2: "#16140f",
    line: "The handbook for a quieter mind.",
    hook: "A short-chapters-with-one-idea kind of book, written to dip in and out and carry about. It has been read, copied, and argued with for six hundred years. And not only by the devout; but the doubtful, the weary, and the spiritually restless.",
    quote: { text: "Immeasurable desires? Immediate restlessness.", src: "From Book I" },
    facts: [["Author", "Thomas à Kempis, c.1380 to 1471"], ["Written", "c.1418 to 1427, in Latin"], ["Where", "Mount St Agnes, near Zwolle"], ["This volume", "Books I & II of four"]],
    idiom: "Tschichold: asymmetric bars, red square, heavy numerals"
  },
  {
    n: 2, slug: "machine-stops", status: "Coming soon", readability: 7.8, pages: 56, place: "An English drawing room, 1909",
    title: "The Machine Stops", sub: "You're soaking in it", author: "E. M. Forster",
    poster: "/images/book/machine-stops.svg",
    cover: "/images/book/machine-stops.webp",
    bg: "#14233f", ink: "#f1e7cb", a1: "#f2c230", a2: "#d23a24",
    line: "Everyone is connected and nobody is present.",
    hook: "Everyone lives alone in cells like bees, talks by screen, and has everything brought by the Machine. Kuno has been to the surface and doubts this Machine. Forster's short story is a warning about the comforts of technology and the dangers of isolation.",
    quote: { text: "O Machine! O Machine!", src: "The Machine Stops" },
    facts: [["Author", "E. M. Forster, 1879 to 1970"], ["First printed", "1909, Oxford and Cambridge Review"], ["Form", "Science fiction short story"], ["Collected", "The Eternal Moment, 1928"]],
    idiom: "Zwart: blocks, overprint and a grid of cells"
  },
  {
    n: 3, slug: "we", status: "Coming soon", readability: 7.9, pages: 248, place: "Soviet Russia, 1920s",
    title: "We", sub: "One state", author: "Evgenii Ivanovich Zamiatin",
    poster: "/images/book/we.svg",
    cover: "/images/book/we.webp",
    bg: "#121212", ink: "#ece5d2", a1: "#c62d17", a2: "#3a3a3a",
    line: "The first great novel of numbered lives.",
    hook: "Glass houses, numbers for names, a surveillance state... sounds familiar? But what happens when a key man falls in love with someone who refuses to be counted? George Orwell reviewed it in 1946 and the books we now know well came after it.",
    quote: { text: "The most sedentary form of life is the most perfect one.", src: "We" },
    facts: [["Author", "Evgenii Zamiatin, 1884 to 1937"], ["Written", "1920 to 1921"], ["First printed", "In English, New York, 1924"], ["In Russia", "Not published at home until the late 1980s"]],
    idiom: "Lissitzky: a wedge into a circle"
  },
  {
    n: 4, slug: "imitation-2", status: "Coming soon", readability: 5.7, pages: 168, place: "A monastery, 15th century",
    title: "The Imitation of Christ, III & IV", sub: "Moral reflections for modern life", author: "Thomas à Kempis",
    poster: "/images/book/imitation-2.svg",
    cover: "/images/book/imitation-2.webp",
    bg: "#b5281a", ink: "#f1e7cb", a1: "#16140f", a2: "#e9dfc6",
    line: "Join the conversation.",
    hook: "Here it becomes a conversation, with the voice of Christ and the voice of the disciple sharing short speeches. Book III is inward consolation and the back and forth with your own restlessness. Book IV prepares for communion.",
    quote: { text: "Love is a great thing.", src: "Book III" },
    facts: [["Author", "Thomas à Kempis, c.1380 to 1471"], ["Form", "A dialogue, in short chapters"], ["Book III", "Inward consolation"], ["Book IV", "On the sacrament"]],
    idiom: "Schmidt: concentric circles and stepped bars"
  },
  {
    n: 5, slug: "notes-underground", status: "Coming soon", readability: 7.0, pages: 164, place: "A Petersburg cellar, 1864",
    title: "Notes from the Underground", sub: "Wallow in it", author: "Fyodor Dostoyevsky",
    poster: "/images/book/notes-underground.svg",
    cover: "/images/book/notes-underground.webp",
    bg: "#f0c23a", ink: "#14110d", a1: "#14110d", a2: "#c9301f",
    line: "Two and two is four but try telling him that.",
    hook: "A perfectly rational future designed for your own good sounds reasonable. But a bitter clerk in a Petersburg cellar wants none of it. He would rather keep his own foolish will and he'll argue with himself all night to prove it. Dostoyevsky's short, furious book is a ride.",
    quote: { text: "I am a sick man... I am a spiteful man.", src: "Part I" },
    facts: [["Author", "Fyodor Dostoyevsky, 1821 to 1881"], ["First printed", "1864, in the magazine Epokha"], ["Parts", "Underground / Apropos of the wet snow"], ["Form", "Novella, in two parts"]],
    idiom: "Trump: heavy lettering, 2 x 2 = 5"
  },
  {
    n: 6, slug: "bushido", status: "Coming soon", readability: 3.7, pages: 136, place: "Meiji Japan, 1900",
    title: "Bushido, the Soul of Japan", sub: "Kickass stoicism", author: "Inazo Nitobé, A.M., Ph.D.",
    poster: "/images/book/bushido.svg",
    cover: "/images/book/bushido.webp",
    bg: "#14234a", ink: "#f2ecdb", a1: "#d9301f", a2: "#f2ecdb",
    line: "Seven virtues to live by.",
    hook: "Rectitude, courage, benevolence, politeness, honour, loyalty, and self control... with swords! Sounds like a decent way to be. Written in English by a Japanese Quaker, Bushido sets the samurai alongside Western chivalry and stoicism. It was a bestseller in the West and in Japan.",
    quote: { text: "A braggart was he who brandished his weapon on undeserved occasions.", src: "Chapter 13" },
    facts: [["Author", "Inazo Nitobé, 1862 to 1933"], ["First printed", "1900, in English, Philadelphia"], ["Later", "Under-Secretary General, League of Nations"], ["Form", "Essay, in seventeen chapters"]],
    idiom: "Schleifer: a flat disc and a slash"
  }
];

// Cover wrap -> real dimensions. Read once per build from the exported image (src/images/book/<slug>.webp or .jpg).
const HEIGHT_MM = 160, PAGE_MM = 80;
export default RAW.map((b) => {
  let wrapMm = 2 * PAGE_MM + 9;
  try { const { w, h } = imageSize(fileURLToPath(new URL(`../${b.cover.replace(/^\//, "")}`, import.meta.url))); wrapMm = (HEIGHT_MM * w) / h; } catch { /* no cover file yet: assume a 9 mm spine */ }
  const r = b.readability, label = r >= 8.5 ? "Very easy" : r >= 7 ? "Easy" : r >= 5.5 ? "Fairly easy" : r >= 4 ? "Standard" : r >= 2.5 ? "Demanding" : "Very demanding";
  return { ...b, readabilityText: r.toFixed(1), readabilityLabel: label, wrapMm: +wrapMm.toFixed(2), spine: +(wrapMm - 2 * PAGE_MM).toFixed(2) };
});
