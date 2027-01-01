# Pictures a program started a task with

A task a connected program started with pictures (`docs/connector.md`, "Pictures") keeps them on one `note` of its timeline,
under `programPictures` in the note's data,
as the references a message's pictures have:
id, name, type, size, digest and the copy's path under `<userData>/attachments/`, never the bytes.
No migration adds it.
A build before it reads the note as its words alone, so it opens the same task and briefs its crewmate without the pictures.
