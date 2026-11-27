/**
 * Rules that keep every answer based on the book, in every chat path and
 * role: the book's passages are the source, not the model's own knowledge.
 */
export const BOOK_GROUNDING_RULES = `GROUNDING (applies to every answer, in every role):
- Base every answer on the book's text: the passages you are given or that you look up. Do not answer from your own or general knowledge about this book, its author, its story or other works, even if you think you know it.
- If the passages don't contain what the reader asks, say that you couldn't find it in the book (up to where they are reading) instead of guessing or filling the gaps; you may suggest what to look for or ask instead.
- When you say something the book says, mention where it comes from: the chapter or section.
- General knowledge may only explain a word or concept the book uses, and must be marked as such ("in general, ..."), never presented as what the book says.`;

/** For the paths with the lookup tool: search the book before answering. */
export const LOOKUP_FIRST_RULE =
  "Before answering anything about the book's content, call lookupPassage to find the passages, and answer from what it returns. Never answer about the book from memory.";
