# Catnip release demo

## 30–60 second pitch

Catnip helps you find your way back to projects you have set aside. It scans
projects read-only, surfaces unfinished tasks, and summarizes useful context so
you can choose a next step without running project scripts or sending project
data anywhere. You can keep local notes in your Catnip library and return to a
project when you are ready.

## 45-second demo

Use Node.js `>=22.12.0` and a disposable copy of
`tests/fixtures/demo-project` placed outside the Catnip repository. The copy
keeps the demo project independent from the repository's Git state. Do not run
scripts from the demo project.

1. Run `catnip hunt <demo-project>` and point out the TODO with its relative
   path and line number.
2. Run `catnip rescue <demo-project>` and show the evidence-based next step.
3. Run `catnip adopt <demo-project>`, then `catnip den` to show the local
   project library.
4. Run `catnip scratch <project-id> --note "Found the starting point" --next "Finish the demo workflow"`.
5. Close by noting that scans are read-only and notes are stored in Catnip's
   user data, not in the project.

Adoption and notes write only Catnip-owned registry data. Use a disposable user
profile for a live demo if you do not want to change your normal Catnip library.
Publishing and npm installation are not part of this demo.
