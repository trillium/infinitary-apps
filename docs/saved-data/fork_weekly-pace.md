# Weekly pace

The `weekly-pace` and `weekly-pace-record` settings rows and a work shape's optional `weekly_pace` are added without a migration version ([Weekly pace](../fork_weekly-pace.md)).
An older build reads none of them and holds nothing, so it starts a task that was waiting for pace by its own rules.
