# WMS automation kit

Runs the code of WMS automations and print forms on your machine: event subscriptions, shared snippets, forms that code
prints and the calculations of layouts. A project exported from WMS
gets ordinary tests: `npm test` in the terminal, in the editor, in CI, or in the loop of a coding agent.

```bash
npm install --save-dev @nus-wms/automation-kit
```

Node 26 or later. The code runs around the same script WMS itself puts around it, and both sides run one set of
[scenarios](scenarios), so what passes here behaves the same there, with these exceptions.

The kit also checks that WMS can take the folder of the project, [print forms](#print-forms) included.

## What the kit does not imitate

The check WMS makes when it takes your code is the final judge. The kit does not imitate:

- **The engine.** Node's V8 runs the code, not GraalJS: the texts of the engine's own errors differ, `Math.sumPrecise` is
  missing in Node 26, syntax newer than WMS takes, such as `using`, is accepted, and dates and numbers formatted without
  a named locale follow your machine's.
- **Some places of an error.** For an error of your own class WMS may name the line in the class, the kit the line with
  `new`. WMS leaves the outer places of a long chain of shared snippets without lines, the kit has them all.
- **Limits** of memory, stack, the log and the size of a result, and the 30 seconds a run may wait for connections.
- **A field WMS refuses to read**, or does not answer.
- **Secrets.** Their masking in the log, and the sign-in of a connection: its address, and an `Authorization` header WMS
  would refuse beside it.
- **A path in a run.** A misspelt path below an absent field reads `null`, as an empty field does:
  [the check](#checking-the-project) finds it, a run does not.
- **Some checks of a save.** WMS also warns of what looks like a secret in the code, and refuses syntax its engine does
  not know. It judges the files that changed, the kit all of them.
- **A layout.** The kit finds the pictures it names and the computed values it declares, and leaves the rest to WMS: its
  fields, its limits, how it prints. A file that is JSON and no layout passes here.
- **What a calculation returns.** WMS checks the types of the values and how many pages and rows there are when it prints.
  In a test you see them in `result`.
- **A value your test leaves out of the print data.** WMS gives every field, label and list it finds in the code. In a test
  the code can catch the error of a missing one, and then the run goes on.
- **A picture**, beyond the name and the size of its file: whether it opens, is of the type its name says, stands upright
  and has sides WMS takes.
- **JSON.** WMS also reads a descriptor with a line break or a tab inside a text. The kit calls it no JSON.
- **A folder named `node_modules`** inside those of the project. The kit passes it by, WMS reads it as any other.
- **The size of the whole project.** WMS reads a limited number of files and bytes at once. The kit counts the
  automations, the print forms, and each file by itself.

The kit is no sandbox either: it runs your code with your rights.

## The code

```js
export default function () {
  const article = event.get("data.productId.article");
  if (!article) return;
  wms.snippets.printLabel({ article, barcode: event.data.barcode });
}
```

WMS runs the function the code exports by default, and a shared snippet answers what it returns. The function may be
`async`, though the caller of a shared snippet does not wait for it. It takes no parameters: `event`, `input` and `wms`
are around it, `event` in a subscription, `input` in a shared snippet and in a print form. Imports open the code; constants and functions of your own may stand before and after the exported one,
and run anew on every call.

Code without an `export default`, whose `return` stands outside a function, works too.

## The first test

The project is the folder with `wms-config.json`, which says `{ "format": 2 }`. Its `package.json`:

```json
{
  "private": true,
  "type": "module",
  "scripts": {
    "prepare": "wms-automation types",
    "pretest": "wms-automation types",
    "test": "wms-automation check && node --test"
  },
  "devDependencies": { "@nus-wms/automation-kit": "^2.1.0" }
}
```

`test/barcode-label.test.js`:

```js
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadProject } from "@nus-wms/automation-kit";

const project = loadProject();

test("a new barcode gets a label", () => {
  const run = project.subscription("barcode-label").run({
    event: { data: { barcode: "4820001234567", productId: "p1" } },
    fields: { "data.productId.article": "MP-60" },
    variables: { PRINTER: "P-7" },
    connections: { "print-server": { json: { jobId: "J-1" } } },
  });
  assert.equal(run.requests[0].json.article, "MP-60");
  assert.equal(run.logs[0].text, "Sent to the printer J-1");
});
```

[examples/project](examples/project) is a whole project. Any test runner will do. WMS runs code in UTC, and
two runners keep the kit from setting it: with Vitest use `pool: "forks"`, and start Jest with `TZ=UTC`.

## Running code

`loadProject(directory?)` finds the nearest folder with `wms-config.json`, from the working directory up.

- `project.subscription(key).run(options)` runs a subscription by the name of its folder.
- `project.snippet(code).run({ input, … })` runs a shared snippet as a call with `input` does: its parameters are checked.
- `project.printForm(key).run(options)` runs [the code of a print form](#running-a-print-form).

A run is synchronous, and nothing leaks from one to the next. It answers:

|            |                                                                                                                                      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `requests` | what the code sent: `connection`, `method`, `path` with the query, `headers` in lower case, `body`, and `json` when the body is JSON |
| `logs`     | `level`, `text` and, for a line of a shared snippet, its code in `source`                                                            |
| `result`   | what a shared snippet or the calculation of a layout returned                                                                        |

The options, each of them optional:

|               |                                                                                                                  |
| ------------- | ---------------------------------------------------------------------------------------------------------------- |
| `event`       | the parts of the event that matter; the kit fills in `eventId`, `type`, `schemaVersion`, `occurredAt`, `context` |
| `fields`      | what `event.get` answers for paths the event does not hold: an object by path, or `(path, language) => value`    |
| `input`       | what a shared snippet is called with                                                                             |
| `variables`   | the values of `wms.variables`                                                                                    |
| `connections` | what each connection answers                                                                                     |
| `limitMs`     | how long the code may run in milliseconds: 5000 by default, `Infinity` for a debugger                            |

A connection or a variable you do not name is unknown to the code, as one missing from WMS is. All shared snippets of the
project are there.

### Answers of a connection

```js
import { unreachable } from "@nus-wms/automation-kit";

const connections = {
  // To every call: 200 with {} unless it says otherwise.
  chat: { status: 201, headers: { "x-id": "7" }, json: { ok: true } },
  // To the first call, then to the second; a third one is a mistake of the test.
  erp: [{ status: 500, body: "busy" }, { json: { id: 1 } }],
  // Decided by the request.
  "print-server": (request) => (request.path === "/status" ? { json: { ready: true } } : unreachable("TIMEOUT")),
};
```

`unreachable` takes `DNS`, `REFUSED`, `TIMEOUT` or `TLS`. The rules of a call are those of WMS: at most 20 calls in a run,
1 MB in a request or an answer, no full address, no way out of the connection's address.

### Running a print form

`project.printForm(key)` takes the name of the form's folder. A form that code prints runs its `index.js`, a layout its
`calculation.js`. The options are the print data beside `variables`, `connections` and `limitMs`; a calculation calls no
connection, so it takes no `connections`:

```js
const { requests } = project.printForm("reader-card").run({
  fields: { title: "Dune" },
  lists: { loans: [{ fields: { "readerId.name": "Ann" }, labels: { takenOn: "5 March" } }] },
  copies: 2,
  variables: { PRINTER: "P-7" },
  connections: { "print-server": {} },
});
assert.deepEqual(requests[0].json.readers, ["Ann, 5 March"]);
```

|            |                                                                                                |
| ---------- | ---------------------------------------------------------------------------------------------- |
| `fields`   | the values of `input.get` by path; `null` for an empty field                                   |
| `labels`   | the texts of `input.label` by path                                                             |
| `lists`    | the rows of `input.rows` by the code of the list, each with its own `fields` and `labels`      |
| `pages`    | `input.pages`: the parameters of each page, all of them texts; one page without any by default |
| `copies`   | `input.copies`, 1 by default                                                                   |
| `user`     | `input.user`: `id` and `name` of who prints                                                    |
| `form`     | `input.form`: `id` and `name` of the form; the name is that of `form.json` by default          |
| `language` | `input.language`: the data language of the print, `null` by default                            |

WMS collects the print data before the run, by the calls it finds in the text of the code: `input.get("…")`,
`input.label("…")`, `input.rows("…")`, and `.field("…")` or `.label("…")` of a row. The code gets nothing else, here as
there: after `const { get } = input` a call `get("title")` fails, whatever the test gives.

A field, a label or a list the test leaves out is a mistake of the test, a `KitError` that says where to add it. A field of
a row that its list does not have fails in WMS too, so do not add it: read it from the rows of the right list.

The test of a calculation reads `result`:

```js
const { result } = project.printForm("shelf-tag").run({ fields: { shelf: "B4", "authorId.name": "Herbert" } });
assert.equal(result.fields.shelfMark, "B4-HER");
```

### Errors

An error the code does not catch is thrown from `run` as a `SnippetError`, so a test that forgets about it is red. Its
message ends with the file and the line. It carries what WMS would show:

```js
assert.throws(() => run({ connections: { "print-server": { status: 503 } } }), {
  kind: "SCRIPT_ERROR",
  reason: "Service Unavailable",
  connection: "print-server",
  httpStatus: 503,
});
```

`kind` is `SCRIPT_ERROR`, `SYNTAX_ERROR`, `PARAMETER`, `LIMIT_EXCEEDED` or `POLICY_VIOLATION`. Beside it are `reason`,
`file`, `line`, `frames`, `connection`, `httpStatus`, `parameter`, `refusal` with `target`, and the `requests` and `logs`
until the error.

A mistake of the test itself is a `KitError`, and `run` throws it even if the code caught it: a field neither the event nor
`fields` answers, an exception inside your stub, more calls than answers.

## Checking the project

```console
$ npx wms-automation check
shared/printLabel/snippet.json:5  "params[1].type" must be one of STRING, NUMBER, BOOLEAN, DATE, OBJECT, ARRAY
```

It tells what WMS would refuse the folder for. First comes the structure: a misplaced or misspelt descriptor, a name WMS
does not take, a file too large, a symbolic link, a missing file of a [print form](#print-forms). Once that is in order,
the code of automations and print forms:

- a field path of `event.get` that leads nowhere, or is not written as a plain text;
- a connection, a variable or a shared snippet that is not there, or is named by a computed value;
- a missing or unknown parameter in a call of a shared snippet, and one the snippet reads but does not declare;
- in the code of a print form, a field or a list of `input` that the form's table does not have, a field of a row while the
  code opens no list, a use of `event`, and a table WMS does not print;
- in the calculation of a layout, a call of a connection, its own or through a shared snippet, and a returned value that
  `computed` of `layout.json` does not declare;
- an import of an unknown library, parameters of the exported function, snippets that call one another in a circle, too
  many paths, snippets, connections or variables.

A field of a row is right when any of the lists the code opens has it. The returned values are judged as far as the code
writes them out: `{ fields: { … } }`, a list of such objects, or `rows.map((row) => ({ … }))`.

The fields of events and of printed tables, and the names of connections and variables come from `.wms/company.json`, the description of your
company that an export from WMS puts into the project. Shared snippets are read from `shared/`. **After a change in WMS,
such as a new connection or attribute, export the project again**: until then the check takes the new name for a mistake.

What it could not judge stands apart and is no problem:

```console
$ npx wms-automation check
No problems found.

Not checked:
subscriptions/catalog.barcode/label/index.js:3  context.userId.name: the description of the company does not show what "context.userId" leads to
```

That happens without the description, for an event it does not have, for an object or a printed table that the user who
exported the project may not read, for print forms when the description is older than they are, and for the values of a
calculation when `computed` of its layout is not written as the kit knows it.

The exit code is 1 when there are problems, and 2 when there is no project. In a test, `project.check()` answers the list
of problems with `file`, `code`, `key`, `line` and `message`, and `project.review()` answers `{ problems, unchecked }`.

## Print forms

```
print-forms/
  library.books/          the table the form prints
    shelf-tag/            the key of a form with a layout
      form.json           kind, name, table; description, purpose, dataLanguage
      layout.json
      calculation.js      when the layout computes something
    reader-card/          the key of a form that code prints
      form.json
      index.js
  images/                 the pictures of all layouts
    logo.png
```

The check of the structure knows these rules:

- `kind` is `LAYOUT` or `SNIPPET`. A form has the files of its kind, named in lower case, and none of the other kind.
- The folder of the table is the `table` of `form.json`. The key has a-z, digits and single hyphens between, at most 64
  characters, and one key is one form, whatever its table.
- A layout names a picture by its file in `print-forms/images/`: `"image": "logo.png"`. Several forms may name one file.
- The name of a picture has a-z, digits, `-`, `_` and `.`, ends with `.png`, `.jpg` or `.jpeg`, and has at most 64
  characters. A picture in use has at most 1 MB as PNG and 4 MB as JPEG, and no two of them have the same content.
- No other file in `print-forms/images/` is over 4 MB: WMS reads the folder whole and stops at a larger one.
- `layout.json` has at most 4 MB, a file of code 64 KB, and a project 500 forms.

WMS judges the rest when it takes the project: see [what the kit does not imitate](#what-the-kit-does-not-imitate).

## Types

```bash
npx wms-automation types
```

It writes the types of your company into `.wms/types`, by the same description and the shared snippets of the project. The
editor then suggests a field path step by step, the lists of a printed table, the names of connections and variables, the
parameters of snippets, and marks what is wrong as you type. The project's `jsconfig.json`:

```json
{ "files": [], "references": [{ "path": ".wms/types" }] }
```

The folder keeps itself out of git. Run the command again after an export, a new folder or a change of parameters; the
scripts `prepare` and `pretest` above do it with `npm install` and `npm test`. What it cannot read it names and leaves
open: any name is taken there.

The check has the last word where the two differ:

- a `return` outside a function, which WMS allows in code without an `export default`, is an error in the editor only;
- a data language in capitals, `name[EN]`, is an error in the editor only;
- a path over more than four references is an error in the check only;
- a field of a row that only another list has is an error in the editor, and what a calculation returns beside `computed`
  is one in the check.

Without a description, these types give the editor `wms`, `event`, `input` and `console`, and take any name:

```json
{
  "compilerOptions": {
    "checkJs": true,
    "strict": false,
    "target": "esnext",
    "module": "esnext",
    "moduleDetection": "force",
    "lib": ["esnext"],
    "types": ["@nus-wms/automation-kit/types"]
  }
}
```

`"strict": false` leaves out errors plain JavaScript cannot mend without type comments, such as the unknown type of a
caught error. `"lib"` keeps the types of a browser out, whose own `event` would take the place of this one, and
`"moduleDetection"` keeps the names of one file out of another.

## Versions

A change that breaks tests written for the kit is a new major version.

Version 2 reads projects of format 2, whose root has `wms-config.json`. A project with `wms-automation.json` is of
format 1: export it from WMS again, or keep `"^1.2.0"` until your WMS exports format 2.

Version 2.1 runs, checks and describes the code of print forms, so `check` may now find mistakes in it. When it lists the
forms under "Not checked", export the project again: their tables are not in an older description.

[MIT](LICENSE). `runtime/decimal.mjs` is [decimal.js](https://github.com/MikeMcl/decimal.js), under its
[own licence](runtime/decimal.LICENCE.md).
