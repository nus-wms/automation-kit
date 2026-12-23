let calls = 0;

export default function () {
  calls++;
  return [input.n, calls];
}
