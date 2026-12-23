const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//;
const SEGMENT_SEPARATOR = /\/|\\|%2f|%5c/i;
const ENCODED_DOT = /%2e/gi;
// Tomcat and Jetty read `..;x` as `..`: a segment's path parameters do not hide a dot segment.
const PATH_PARAMETERS = /(?:;|%3b).*/i;
const PATH_CHARACTERS = /%[0-9A-Fa-f]{2}|[A-Za-z0-9\-._~!$&'()*+,;=:@/?]/y;

export type Resolved = { path: string } | { refusal: "FULL_URL" | "OUTSIDE_ADDRESS"; target: string };

/** Where a call goes below the connection's address, or why it may not leave that address. */
export function resolve(path: string, query: Record<string, string[]>): Resolved {
  const [withoutFragment = ""] = path.split("#", 1);
  const [target = ""] = withoutFragment.split("?", 1);
  if (SCHEME.test(withoutFragment) || withoutFragment.startsWith("//") || withoutFragment.startsWith("\\\\")) {
    return { refusal: "FULL_URL", target };
  }
  if (target.split(SEGMENT_SEPARATOR).some(isDots)) return { refusal: "OUTSIDE_ADDRESS", target };
  const own = withoutFragment.slice(target.length + 1);
  const queries = Object.entries(query).flatMap(([name, values]) =>
    values.map((value) => `${encodeQuery(name)}=${encodeQuery(value)}`),
  );
  if (own !== "") queries.unshift(encodePath(own));
  const search = queries.length === 0 ? "" : `?${queries.join("&")}`;
  return { path: `/${encodePath(target.replace(/^\/+/, ""))}${search}` };
}

function isDots(segment: string): boolean {
  const plain = segment.replace(PATH_PARAMETERS, "").replace(ENCODED_DOT, ".");
  return plain === "." || plain === "..";
}

/** Everything but unreserved characters, a space as `%20`. */
function encodeQuery(text: string): string {
  return encodeURIComponent(wellFormed(text)).replace(/[!~'()]/g, escaped);
}

/** Keeps the separators and escapes already in the text; anything else outside a path's characters is escaped. */
function encodePath(text: string): string {
  let encoded = "";
  let rest = 0;
  while (rest < text.length) {
    PATH_CHARACTERS.lastIndex = rest;
    const kept = PATH_CHARACTERS.exec(text)?.[0];
    const taken = kept ?? String.fromCodePoint(text.codePointAt(rest) ?? 0);
    encoded += kept ?? encodeURIComponent(wellFormed(taken)).replace("?", "%3F");
    rest += taken.length;
  }
  return encoded;
}

/** The sandbox's encoder writes half of a surrogate pair as a question mark. */
function wellFormed(text: string): string {
  return text.replace(/\p{Surrogate}/gu, "?");
}

function escaped(character: string): string {
  return `%${character.charCodeAt(0).toString(16).toUpperCase()}`;
}
