/** A mistake of the test, not of the code under test: `run` throws it whatever the code did with it. */
export class KitError extends Error {
  override name = "KitError";
}
