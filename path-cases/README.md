# Path cases

Each file is a part of a company's description, as WMS writes it into `.wms/company.json`, and what comes of field paths
that start in one of its objects. The kit judges them in its own tests, and WMS judges the same files in the tests of its
own field paths. A case that fails on one side only means that the two differ.

| Key             | Meaning                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------- |
| `about`         | what the case shows                                                                           |
| `dataLanguages` | the data languages of the company                                                             |
| `root`          | the object the paths start in                                                                 |
| `objects`       | the objects, as in the description                                                            |
| `paths`         | for each path `ok`, `unchecked`, or the code of the problem; `unchecked` leads into an object |
|                 | that is not among the `objects`, and WMS takes such a one for an object the user may not read |

An unknown key fails the case on both sides.
