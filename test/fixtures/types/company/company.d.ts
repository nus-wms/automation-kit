// What `wms-automation types` writes, by hand and for one event.
interface WmsCompany {
  language: "de" | "en";
  connection: "chat" | "print-server";
  variable: "PRINTER";
}
interface WmsObjects {
  event: { context: WmsPart<"context">; data: WmsPart<"data"> };
  context: { userId: WmsRef<unknown>; offline: WmsValue };
  data: {
    barcode: WmsValue;
    productId: WmsRef<"product">;
    containerId: WmsRef<"container">;
    size: WmsGroup;
  };
  product: {
    article: WmsValue;
    name: WmsLocalized;
    parentId: WmsRef<"product">;
    "attributes.color": WmsNamedLocalized;
    "attributes.grade": WmsNamed;
    "attributes.mass": WmsValue;
  };
  container: {
    code: WmsValue;
    documentId: WmsMany<{ RECEIPT: "receipt"; ORDER: unknown }>;
    size: WmsPart<"size">;
  };
  receipt: { number: WmsValue };
  size: { height: WmsValue };
}
interface WmsSharedSnippets {
  printLabel: (input: { code: string; order?: object; copies?: number }) => any;
  report: (input?: WmsNoParameters) => any;
}
