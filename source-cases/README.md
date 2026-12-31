# Source cases

Each file is the code of a subscription, of a shared snippet or of a print form, what the company has around it and what WMS refuses the
code for. The kit judges them in its own tests, and WMS judges the same files in the tests of its check of a save. A case
that fails on one side only means that the two differ.

| Key           | Meaning                                                                           |
| ------------- | --------------------------------------------------------------------------------- |
| `about`       | what the case shows                                                               |
| `code`        | the code of a subscription                                                        |
| `snippet`     | in place of `code`: which of the `snippets` is judged                             |
| `form`        | in place of `code`: the code of a print form                                      |
| `calculation` | in place of `code`: the calculation of a layout                                   |
| `lists`       | with `form` or `calculation`: the lists of the table                              |
| `computed`    | with `calculation`: what the layout declares, in `header`, `pages` and `rows`     |
| `connections` | the names of the connections                                                      |
| `variables`   | the names of the variables                                                        |
| `snippets`    | the parameters and the code of each shared snippet, by its code                   |
| `problems`    | `code` and, where the problem has one, `line`; in the order of the lines, exactly |

An unknown key fails the case on both sides.

- Every path of an event, of a print and of a row leads to a field here: `path-cases` judges the paths.
- WMS has no JavaScript engine in these tests, so it takes a problem `Syntax` as given. Such a case has code that no
  engine reads, with the same line in all of them.
- WMS judges a problem of an import together with the rest, and the engine stops at it. A case with such a problem has no
  other one.
