function check(value) {
  if (!value) throw new RangeError("empty");
}

const run = () => [1].forEach(() => check(0));
run();
