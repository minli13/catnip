# Sample CLI output

The task-scan example is from the checked-in demo fixture. Recovery details
such as activity date, Git status, and detected stack vary by project.

```text
$ catnip hunt ./demo-project
src/app.js:1  TODO  finish the demo workflow

0 FIXME · 0 HACK · 1 TODO · 0 BUG · 0 NOTE · 0 OPTIMIZE · 0 XXX · 0 TASK
```

```text
$ catnip rescue ./demo-project
( ^.^ )
demo-project
Path: <demo-project path>
Last activity: <project-specific activity>
Unfinished markers: 1
Next step: Start with TODO in src/app.js:1 — finish the demo workflow
```
