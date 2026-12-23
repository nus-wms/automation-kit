const given = { list: [1], when: new Date(0) };
const result = wms.snippets.change({ given });
wms.log(given.list, result);
wms.log(typeof wms.snippets.nothing(), wms.snippets.nothing() === undefined);
