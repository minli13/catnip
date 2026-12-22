# Catnip release demo

## 30–60 second pitch

Catnip helps you find your way back to projects you have set aside. It scans
projects read-only, surfaces unfinished tasks, and summarizes useful context so
you can choose a next step without running project scripts or sending project
data anywhere. You can keep local notes in your Catnip library and return to a
project when you are ready.

## 60-second demo

Use Node.js `>=22.12.0` and a disposable copy of
`tests/fixtures/demo-project` placed in a child folder under a temporary
projects root outside the Catnip repository. The copy keeps the demo project
independent from the repository's Git state. Do not run scripts from the demo
project. Use a disposable Catnip user profile so adoption and notes do not
change your normal library. Install the published package in the fresh terminal
with `npm install --global @minli13/catnip@VERSION` in an isolated npm prefix. Replace VERSION with the confirmed published version and verify that the terminal resolves that installation.

1. Run `catnip stray <projects-root> --days 0` to find the copied project.
2. Run `catnip hunt <demo-project>` and point out the TODO's relative path and
   line number, then run `catnip rescue <demo-project>` to show the next step.
3. Run `catnip adopt <demo-project>` and copy the ID from its output.
4. Run `catnip scratch <project-id> --note "Found the starting point" --next "Finish the demo workflow"`, then `catnip den` to show the library. Run `catnip scratch <project-id> --list` to verify the saved note.
5. If an editor is configured, run `catnip pounce <project-id>` to open the
   project explicitly.
6. Close by noting scans are read-only and notes are stored in Catnip's user
   data, not in the project.

Adoption and notes write only Catnip-owned registry data. Configure an editor
in the disposable profile before the demo if you want to show `pounce`.
Never use your normal Catnip profile for the demo.
