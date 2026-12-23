const { printer } = wms.connections;
const paths = ["/склад/1 а", "a//b", "/a///b", "", "/%41%zz%2F", "/a?x=1 2&y=ї", "/a?", "/a#b?c", "/a:b@c;d=1,2!$&'()*+", '/"<>\\^`{|}', "/...", "/a..b", "/\ud83d"];
for (const path of paths) printer.get(path);
printer.get();
