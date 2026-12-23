const day = new Date("2026-07-01T09:05:00Z");
wms.log((1234567.891).toLocaleString("uk-UA"), (1234.5).toLocaleString("en-US", { style: "currency", currency: "USD" }));
wms.log(day.toLocaleDateString("uk-UA"), day.toLocaleDateString("en-US", { dateStyle: "long" }));
wms.log(["ї", "и", "і", "z"].sort((a, b) => a.localeCompare(b, "uk")), "ІЖАК".toLowerCase(), "a-b-c".replaceAll("-", ""));
