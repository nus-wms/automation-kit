await null;
const load = async () => {
  await null;
  throw new Error("late");
};
await load();
