# Scenarios

Each folder is one behaviour of code in WMS: the code, what surrounds it and what must come of it. The kit runs them
in its own tests, and WMS runs the same files in the tests of its sandbox. A scenario that fails on one side only means
that the two differ.

- `index.js` is the code of a subscription or of a print form; `<code>.js` is a shared snippet.
- `scenario.json` describes the run. An unknown key fails the scenario on both sides.

| Key           | Meaning                                                                                                                            |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `about`       | what the scenario shows                                                                                                            |
| `entry`       | `event` with the `paths` the code reads through `event.get`, `snippet` with its `input`, or the print data in `print` or `compute` |
| `snippets`    | the parameters of each shared snippet, by its code                                                                                 |
| `variables`   | the values of `wms.variables`                                                                                                      |
| `fields`      | what WMS answers for the paths the event does not hold                                                                             |
| `fieldsIn`    | the same by the language the code chose                                                                                            |
| `connections` | the answers of each connection, in order: `status`, `headers`, `body`, or `unreachable` with a cause                               |
| `expect`      | `error`, `logs`, `requests`, `result`, `language`; an absent one means there is none                                               |

`entry.print` runs the code of a print form, `entry.compute` the calculation of a layout, which answers a `result`. The
print data is `user` and `form` with `id` and `name`, and what the code reads: `fields`, `labels`, `lists` with the rows
of each list as `{ fields, labels }`, `pages`, `copies` and `language`. An absent one is empty, one empty page, 1 and
none.

`expect.error.message` is always there. It is a text for the words of WMS, and `null` for the words of the JavaScript
engine or of a failed connection, which differ between the two sides. Any other absent key of `error` means there is none.

`expect.language` is the language WMS was asked in, so the code of such a scenario reads a field after it chooses one.
