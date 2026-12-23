# Search — text and files

- **Text is searched and files are found (`rg --files`) with `rg`, not `grep` or `find`, in a command typed in the Bash tool and in a script Claude writes and runs alike.** `find` stays for what `rg` cannot do. A text search of a folder names the folder: with no path, `rg` can read a stdin that is a pipe or a socket instead.
- **An `rg` result is read as complete, or as absence, only once what the command leaves out is accounted for**: the files `rg` skips unless told otherwise, such as hidden and ignored ones and symlinks, and what the glob or the pattern does not match the way `rg` reads it.
