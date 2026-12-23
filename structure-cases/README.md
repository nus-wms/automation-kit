# Structure cases

Each file is one folder with the code of automations and what is wrong with it. The kit judges them in its own tests, and
WMS judges the same ones with the reader it takes a repository by. A case that fails on one side only means that the two
differ.

| Key        | Meaning                                                                                                |
| ---------- | ------------------------------------------------------------------------------------------------------ |
| `about`    | what the case shows                                                                                    |
| `files`    | the files by their paths: a text, `{ "base64": … }`, or `{ "text": …, "times": … }` for a repeated one |
| `problems` | the `code`, the `file` and, for a problem inside a descriptor, the `key`                               |

Every problem is listed. The order within one file does not matter, and an unknown key fails the case on both sides.
