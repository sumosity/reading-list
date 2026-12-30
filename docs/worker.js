import { findAuthors, guessGenres, linkAuthor, linkBook, parseLibrary, searchLibrary, settle } from "./library.js";

const ready = fetch("data/books.txt").then(async (res) => {
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseLibrary(await res.text());
});
ready.catch(() => {});

const JOBS = {
  search: searchLibrary,
  link: (lib, books) => books.map((b) => linkBook(lib, b) ?? linkAuthor(lib, b.author)),
  authors: (lib, { name, own }) => findAuthors(lib, name, own),
  settle: (lib, { items, own, fill }) => items.map((it) => settle(lib, it, own, fill)),
  guess: (lib, books) => books.map((b) => guessGenres(lib, b)),
};

onmessage = async ({ data: { id, job, value } }) => {
  try {
    postMessage({ id, result: JOBS[job](await ready, value) });
  } catch {
    postMessage({ id, result: null });
  }
};
