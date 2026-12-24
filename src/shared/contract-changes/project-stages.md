Adds the requests `inf:project-stages:get` and `inf:project-stages:change`, which read and change the shared release ladder, each project's goal, track and gate results, and `inf:settings:project-map:get` and `inf:settings:project-map:set`, which read and write the Project map switch.
A view asks them of a home that lists this change; a side without it has no such requests and sends none.
It also adds `inf:work:project-gates`, which a crewmate on a computer that runs work sends to read or record a gate result at the home; a computer says in words that an older home lacks it and sends nothing.
A window's `thisMac` carries `projectMap` when the home lists this change, so Settings, General draws the Project map switch there.
