# Structure cases

Each file is one folder of a project and what is wrong with it: here of automations and of the root file, in
[print-forms](print-forms) of print forms. The kit judges them in its own tests, and
WMS judges the same ones with the reader it takes a repository by. A case that fails on one side only means that the two
differ.

| Key        | Meaning                                                                                                                                                     |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `about`    | what the case shows                                                                                                                                         |
| `files`    | the files by their paths: a text, `{ "text": …, "times": … }` for a repeated one, or `{ "base64": … }`, with `"bytes": …` filled up with zeros to that size |
| `links`    | the paths that are symbolic links, if there are any                                                                                                         |
| `problems` | the `code`, the `file` and, for a problem inside a descriptor, the `key`                                                                                    |

Every problem is listed. The order within one file does not matter, and an unknown key fails the case on both sides.

A picture in a case is a real one, so that nothing but the rule of the case is broken. What WMS alone judges, a layout and
what is inside a picture, has no case.
