export default function () {
  const author = input.get("authorId.name").slice(0, 3).toUpperCase();
  return { fields: { shelfMark: `${input.get("shelf") ?? "?"}-${author}` } };
}
