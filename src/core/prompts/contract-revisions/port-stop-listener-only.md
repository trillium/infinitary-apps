# A port stop ends only the listener

A crewmate stopped a local server it had started with `lsof -ti tcp:PORT | xargs kill`.
`lsof -ti tcp:PORT` lists every program with a socket on that port, its clients as well as the server, and the app's own process held a client connection to the server at the time, so the stop ended the app.
The person's browser with the server's page open, another tool, or a helper the app starts can be a client of a task's server in the same way.

The one served home of the new rule is `CREWMATE_STOPS_LINE` in `src/core/pi/piResources.ts`, served to every crewmate whose shell has `infinitary-stops-axi`.
It now tells a crewmate to stop a server by its port by ending only the program listening on it, with `lsof -ti tcp:PORT -sTCP:LISTEN | xargs kill` as the example, and never every program connected to the port, naming why.
It covers a stop the crewmate registers and one it runs itself, so it sits beside what a stop deletes and stops, not in the stops command's help, which a crewmate reads only after registering.
The example names a program found on a Mac and on Linux; on Windows the same rule holds through the system's own listing of a port's listener.
This changes no first mate fixed context and adds about 58 tokens to a crewmate whose shell has the stops command.

## Served sentence ledger

- Added (crewmate prompt, with the stops command): To stop a server by its port, end only the program listening on it, such as `lsof -ti tcp:PORT -sTCP:LISTEN | xargs kill`; never end every program connected to the port, since Infinitary itself or the captain's browser may be one.

`node scripts/served-sentences.ts` lists no served sentence removed or altered.
