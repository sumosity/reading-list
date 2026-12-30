import { findAuthors, guessGenres, linkAuthor, linkBook, parseLibrary, searchLibrary, settle } from "./library.js";

// 取り込めなかったときは、次に使うときに取り直す
let library = null;
function ready() {
  library ??= fetch("data/books.txt").then(async (res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return parseLibrary(await res.text());
  }).catch((err) => {
    library = null;
    throw err;
  });
  return library;
}

const JOBS = {
  search: searchLibrary,
  link: (lib, books) => books.map((b) => linkBook(lib, b) ?? linkAuthor(lib, b.author)),
  authors: (lib, { name, own }) => findAuthors(lib, name, own),
  settle: (lib, { items, own }) => items.map((it) => settle(lib, it, own, it.fill)),
  guess: (lib, books) => books.map((b) => guessGenres(lib, b)),
};

onmessage = async ({ data: { id, job, value } }) => {
  try {
    postMessage({ id, result: JOBS[job](await ready(), value) });
  } catch {
    postMessage({ id, result: null });
  }
};
