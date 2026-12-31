return {
  fields: { heading: input.get("title").toUpperCase(), nothing: null, skipped: undefined },
  pages: input.pages.map((page) => ({ mark: page.code.length })),
  rows: { loans: input.rows("loans").map((row) => ({ weeks: row.field("days") / 7 > 1 })) },
};
