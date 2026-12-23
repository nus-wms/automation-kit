const text = `
export default function () {}
`;
// export default function () {}
const found = { export: /export default/.test(text) };
switch (3) {
  case 1:
    found.export
  default:
    wms.log(found.export);
}
if (found.export) return;
wms.log("never");
