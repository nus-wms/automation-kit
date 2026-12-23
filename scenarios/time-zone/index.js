const day = new Date("2026-07-01T00:30:00Z");
wms.log(day.getHours(), day.getTimezoneOffset(), new Date(2026, 6, 1).toISOString());
wms.log(Intl.DateTimeFormat().resolvedOptions().timeZone);
