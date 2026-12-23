const goods = {
  import(value) {
    return value;
  },
};
class Store {
  import(value) {
    return value + 1;
  }
}
wms.log(goods.import(1), new Store().import(1));
